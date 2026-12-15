import { Component, EventEmitter, Input, NgZone, OnInit, Output } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { EstadosEP } from '../../../models/estadosEP';
import { ViewCentroCosto } from '../../../models/nestViewCentroCosto';
import { TiposMovimientos } from '../../../models/tiposMovimientos';
import { etiquetaGastoService } from '../../../services/sEtiquetaGasto.service';

declare var Swal: any;

@Component({
  selector: 'app-get-view-centro-costo',
  templateUrl: './get-view-centro-costo.component.html',
  styleUrls: ['./get-view-centro-costo.component.css']
})
export class GetViewCentroCostoComponent implements OnInit {

  @Input() tipo: number;
  @Input() flujos: ViewCentroCosto[];

  @Output() popUpEmit = new EventEmitter;
  @Output() popUpload = new EventEmitter;

  tiposMovimiento: TiposMovimientos;
  estadosEP: EstadosEP;
  idMovimiento: number | null;
  egreso: number | null;
  ingreso: number | null;
  idMovimientoEP: number | null;

  // Caja chica
  cajaChica: any = null;
  etiquetasCajaChica: any[] = [];
  etiquetaCajaChica: number = 0;
  etiquetaCajaChicaOriginal: number = 0;
  cargandoCajaChica = false;
  guardandoCajaChica = false;

  constructor(
    private etiquetaGastoService: etiquetaGastoService,
    private zone: NgZone
  ) { }

  ngOnInit() {
    this.tiposMovimiento = environment.tiposOC;
    this.estadosEP = environment.estadoEP;
    this.idMovimiento = null;
    this.egreso = null;
    this.ingreso = null;
  }

  update() {
    this.popUpload.emit('upload');
  }

  esCajaChica(movimiento: any): boolean {
    return !!movimiento && Number(movimiento.tipoOC) === Number(environment.tiposOC.cajaChica);
  }

  PopUp(movimiento: ViewCentroCosto) {
    switch (Number(movimiento.tipoOC)) {
      case this.tiposMovimiento.ordenCompra:
        this.idMovimiento = movimiento.idMovimiento;
        break;
      case this.tiposMovimiento.egreso:
        this.egreso = movimiento.idMovimiento;
        break;
      case this.tiposMovimiento.ingreso:
        this.ingreso = movimiento.idMovimiento;
        break;
      case this.tiposMovimiento.ordenPedido:
        this.idMovimientoEP = movimiento.idMovimiento;
        break;
      case environment.tiposOC.cajaChica:
        this.abrirCajaChica(movimiento);
        break;
      default:
        break;
    }
  }

  /************ Caja chica ************/

  private abrirCajaChica(movimiento: any) {
    this.cajaChica = movimiento;
    this.etiquetasCajaChica = [];
    this.etiquetaCajaChica = 0;
    this.etiquetaCajaChicaOriginal = 0;
    this.cargandoCajaChica = true;

    const idCentroCosto = Number(movimiento.idCentroCosto);
    const idMovimiento = Number(movimiento.idMovimiento);

    this.etiquetaGastoService.getEtiquetasGastos().subscribe(
      (etiquetas) => this.zone.run(() => {
        this.etiquetasCajaChica = (etiquetas || [])
          .filter((e: any) => e && e.isActive !== false && (!idCentroCosto || Number(e.idCentroCosto) === idCentroCosto))
          .sort((a: any, b: any) => String(a.nombreEtiqueta).localeCompare(String(b.nombreEtiqueta)));
      }),
      () => this.zone.run(() => { this.etiquetasCajaChica = []; })
    );

    this.etiquetaGastoService.getEtiquetasRelaciones().subscribe(
      (relaciones) => this.zone.run(() => {
        const actual = relaciones && idMovimiento ? Number(relaciones[idMovimiento] || 0) : 0;
        this.etiquetaCajaChica = actual;
        this.etiquetaCajaChicaOriginal = actual;
        this.cargandoCajaChica = false;
      }),
      () => this.zone.run(() => { this.cargandoCajaChica = false; })
    );
  }

  get estadoCajaChica(): string {
    return this.cajaChica && Number(this.cajaChica.estado) === Number(this.estadosEP.Anulado) ? 'Anulado' : 'Pagado';
  }

  get metodoPagoCajaChica(): string {
    switch (Number(this.cajaChica && this.cajaChica.metodoPago)) {
      case 2: return 'Efectivo';
      case 3: return 'Cheque';
      case 4: return 'Transferencia';
      default: return '—';
    }
  }

  get cajaChicaSinCambios(): boolean {
    return Number(this.etiquetaCajaChica) === Number(this.etiquetaCajaChicaOriginal);
  }

  guardarCajaChica() {
    const idMovimiento = Number(this.cajaChica && this.cajaChica.idMovimiento);
    const etiqueta = Number(this.etiquetaCajaChica);

    if (!idMovimiento) {
      Swal.fire('Caja chica', 'El movimiento no tiene identificador, no se puede asignar la etiqueta', 'error');
      return;
    }
    if (!etiqueta) {
      Swal.fire('Caja chica', 'Seleccione una etiqueta', 'warning');
      return;
    }

    this.guardandoCajaChica = true;
    this.etiquetaGastoService.asignarEtiquetaAMovimiento(idMovimiento, etiqueta).subscribe(
      () => this.zone.run(() => {
        this.guardandoCajaChica = false;
        this.cajaChica = null;
        Swal.fire('Caja chica', 'Se ha asignado la etiqueta correctamente', 'success');
        this.update();
      }),
      () => this.zone.run(() => {
        this.guardandoCajaChica = false;
        Swal.fire('Caja chica', 'Ha ocurrido un error al guardar la etiqueta', 'error');
      })
    );
  }

  cerrarCajaChica() {
    this.cajaChica = null;
  }

}
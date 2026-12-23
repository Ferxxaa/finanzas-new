import { Component, OnInit, Output, EventEmitter, Input, ViewChild } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Movimiento, MovimientoRelationShip } from '../../../models/movimiento';
import { sMovimientoService } from '../../../services/sMovimiento.service';
import { etiquetaGastoService } from '../../../services/sEtiquetaGasto.service';
import { centroCostoService } from '../../../services/sCentroCostoNest.service';
import { CentroCosto } from '../../../models/nestCentroCosto';
import { CondicionPopUpComponent } from '../condicion-pop-up/condicion-pop-up.component';
import { TipoGastoPopUpComponent } from '../tipo-gasto-pop-up/tipo-gasto-pop-up.component';

declare var Swal: any;

@Component({
  selector: 'app-directo-pop-up',
  templateUrl: './directo-pop-up.component.html',
  styleUrls: ['./directo-pop-up.component.css'],
  providers: [
    sMovimientoService,
    centroCostoService
  ]
})
export class DirectoPopUpComponent implements OnInit {

  @Input() idMovimiento: number;
  @Output() close = new EventEmitter()
  @Output() update = new EventEmitter()

  @ViewChild(CondicionPopUpComponent) estadoPagoComponent: CondicionPopUpComponent;
  @ViewChild(TipoGastoPopUpComponent) tipoGastoPopUpComponent: TipoGastoPopUpComponent;

  movimiento$: Observable<MovimientoRelationShip>
  movimiento: MovimientoRelationShip | null;

  // Cambio de centro de costo
  centrosCosto: CentroCosto[] = [];
  idCentroCostoSeleccionado: number = 0;
  idCentroCostoOriginal: number = 0;
  guardando = false;

  constructor(
    private movimientoService: sMovimientoService,
    private etiquetaGastoService: etiquetaGastoService,
    private centroCostoService: centroCostoService
  ) {
    this.movimiento = null;
  }

  ngOnInit() {
    this.movimiento$ = this.movimientoService.getMovimientoById(this.idMovimiento);
    this.movimiento$.subscribe(res => {
      this.movimiento = res;
      this.movimiento.etiquetaGasto = Number(this.movimiento.etiquetaGasto) || 0;
      this.idCentroCostoOriginal = this.idDeCentroCosto((this.movimiento as any).centroCosto);
      this.idCentroCostoSeleccionado = this.idCentroCostoOriginal;
      this.cargarCentrosCosto();
      this.cargarEtiquetaRelacion();
    });
  }

  /************ Centro de costo ************/

  /** El centro de costo puede venir como objeto o como id. */
  private idDeCentroCosto(cc: any): number {
    if (!cc) { return 0; }
    return Number(typeof cc === 'object' ? cc.idCentroCosto : cc) || 0;
  }

  private esActivo(cc: any): boolean {
    if (!cc) { return false; }
    const valor = cc.isActive !== undefined ? cc.isActive : cc.activo;
    if (valor === undefined || valor === null) { return true; }
    return !(valor === false || valor === 0 || valor === '0' || valor === 'false');
  }

  /** Centros activos + el actual del movimiento (aunque esté inactivo, para que se vea). */
  private cargarCentrosCosto() {
    this.centroCostoService.getCentroCosto().pipe(
      map((centros: CentroCosto[]) => (centros || [])
        .filter(cc => this.esActivo(cc) || Number(cc.idCentroCosto) === this.idCentroCostoOriginal)
        .sort((a: any, b: any) => String(a.nombreCentroCosto || '').localeCompare(String(b.nombreCentroCosto || ''))))
    ).subscribe(centros => this.centrosCosto = centros);
  }

  get centroCostoCambiado(): boolean {
    return !!this.idCentroCostoSeleccionado && this.idCentroCostoSeleccionado !== this.idCentroCostoOriginal;
  }

  get centroCostoSeleccionado(): any {
    return this.centrosCosto.find(cc => Number(cc.idCentroCosto) === Number(this.idCentroCostoSeleccionado)) || null;
  }

  private nombreCentro(id: number): string {
    const cc: any = this.centrosCosto.find(c => Number(c.idCentroCosto) === Number(id));
    return cc ? cc.nombreCentroCosto : 'Centro de costo ' + id;
  }

  /** Deja el centro elegido en el movimiento (y su área de negocio, si el centro la trae). */
  private aplicarCentroCosto(movimiento: any) {
    const cc: any = this.centroCostoSeleccionado;
    if (!cc) { return; }
    movimiento.centroCosto = (movimiento.centroCosto && typeof movimiento.centroCosto === 'object')
      ? { ...movimiento.centroCosto, ...cc }
      : cc.idCentroCosto;
    if (cc.areaNegocio) {
      movimiento.areaNegocio = cc.areaNegocio;
    }
  }

  /************ Etiqueta ************/

  private cargarEtiquetaRelacion() {
    if (!this.movimiento) {
      return;
    }
    this.etiquetaGastoService.getEtiquetasRelaciones().subscribe(relaciones => {
      const id = Number(this.movimiento.idMovimiento || this.idMovimiento) || 0;
      const etiquetaRelacion = Number(relaciones && relaciones[id]) || 0;
      if (etiquetaRelacion) {
        this.movimiento.etiquetaGasto = etiquetaRelacion;
        if (this.tipoGastoPopUpComponent) {
          this.tipoGastoPopUpComponent.etiquetaGasto = etiquetaRelacion;
          this.tipoGastoPopUpComponent.idEtiquetaGasto = etiquetaRelacion;
        }
      }
    });
  }

  private guardarRelacionEtiqueta(movimiento: Movimiento) {
    const idMovimiento = Number((movimiento as any).idMovimiento || this.idMovimiento) || 0;
    const etiqueta = Number((movimiento as any).etiquetaGasto) || 0;
    if (!idMovimiento || !etiqueta) {
      return;
    }
    this.etiquetaGastoService.asignarEtiquetaAMovimiento(idMovimiento, etiqueta).subscribe();
  }

  /************ Acciones ************/

  closeEvent() {
    this.close.emit();
  }

  updateEmit() {
    this.update.emit();
    this.Cerrar();
  }

  guardar(movimiento: Movimiento) {
    if (this.guardando) { return; }

    if (!this.centroCostoCambiado) {
      this.ejecutarGuardado(movimiento, false);
      return;
    }

    // Cambio de centro de costo: se confirma antes, porque mueve el gasto a otro centro
    Swal.fire({
      title: 'Cambiar centro de costo',
      html: 'Este egreso se moverá de <b>' + this.nombreCentro(this.idCentroCostoOriginal) +
        '</b> a <b>' + this.nombreCentro(this.idCentroCostoSeleccionado) + '</b>.<br>¿Desea continuar?',
      type: 'warning',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, cambiar',
      cancelButtonText: 'Cancelar'
    }).then((result: any) => {
      if (result && (result.value || result.isConfirmed)) {
        this.ejecutarGuardado(movimiento, true);
      }
    });
  }

  private ejecutarGuardado(movimiento: Movimiento, cambioCentro: boolean) {
    if (cambioCentro) {
      this.aplicarCentroCosto(movimiento);
    }
    this.guardando = true;
    this.estadoPagoComponent.updateEP();
    this.movimientoService.updateMovimiento(movimiento).subscribe(res => {
      this.guardando = false;
      this.guardarRelacionEtiqueta(movimiento);
      if (cambioCentro) {
        this.idCentroCostoOriginal = this.idCentroCostoSeleccionado;
        Swal.fire('Egreso directo', 'Se cambió el centro de costo a ' + this.nombreCentro(this.idCentroCostoSeleccionado), 'success');
        this.updateEmit();
      }
    }, () => {
      this.guardando = false;
      Swal.fire('Egreso directo', 'No se pudo guardar el movimiento', 'error');
    });
  }

  Cerrar() {
    this.close.emit();
  }

}
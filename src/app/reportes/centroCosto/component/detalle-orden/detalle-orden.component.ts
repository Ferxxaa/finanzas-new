import { Component, Input, OnInit } from '@angular/core';
import { Observable } from 'rxjs';
import { sOrdenComra } from '../../../../services/sOrdenComra.service';
import { ReporteDetalleTipoGastoEntity } from '../../../../models/reporteCentroCosto';
import { ReporteCentroCostoService } from '../../../../services/Nest/reporteCentroCostoConsolidado.service';
import { viewReportCentroCostoService } from '../../../../services/sViewReportCentroCosto.service';
import { viewCentroCostoService } from '../../../../services/sViewCentroCosto.service';
import { ResumenTipoGastoService } from '../../../../services/resumen-tipo-gasto.service';
import { etiquetaGastoService } from '../../../../services/sEtiquetaGasto.service';
import 'rxjs/add/observable/of';
import 'rxjs/add/operator/map';
import 'rxjs/add/operator/shareReplay';

@Component({
  selector: 'app-detalle-orden',
  templateUrl: './detalle-orden.component.html',
  styleUrls: ['./detalle-orden.component.css'],
  providers: [
    ReporteCentroCostoService,
    viewReportCentroCostoService,
    viewCentroCostoService,
    ResumenTipoGastoService
  ]
})
export class DetalleOrdenComponent implements OnInit {

  @Input() idCentroCosto: number;
  @Input() totalOC: number;
  @Input() ingresos: number;
  @Input() duracion: number;

  tiposGasto$: Observable<ReporteDetalleTipoGastoEntity[]>;
  nombreCentroCosto: string;

  graph: boolean;
  etiquetasCargadas = false;
  etiquetasVisibles = false;
  etiquetaTotales$: Observable<any[]>;
  etiquetaDetalle$: Observable<any[]>;

  constructor(
    private OrdenCompra: sOrdenComra,
    private etiquetaGastoService: etiquetaGastoService,
    private ReporteCentroCostoService: ReporteCentroCostoService,
    private resumenTipoGastoService: ResumenTipoGastoService
  ) {
    this.tiposGasto$ = null;
    this.graph = false;
  }

  ngOnInit() {
    if (!this.idCentroCosto) {
      this.tiposGasto$ = Observable.of([]);
      return;
    }

    // Misma lógica que el "Resumen de tipos de costo" de /ViewCentroCosto (incluye cajas chicas y SIN CLASIFICAR)
    this.tiposGasto$ = this.resumenTipoGastoService.getResumen(this.idCentroCosto)
      .map(({ tipos, subTipos }) => tipos
        // las bolsas en $0 no se muestran
        .filter(t => !this.resumenTipoGastoService.esBolsa(t) || Math.round(this.num(t.monto)) !== 0)
        .map(t => ({
          ...t,
          totalTipoGasto: this.num(t.monto),
          detalleSubTipoGasto: subTipos
            .filter(s => String(s.idTipoGasto) === String(t.idTipoGasto))
            .map(s => ({ ...s, totalSubTipoGasto: this.num(s.monto) }))
        })) as any);
  }

  cargarEtiquetas() {
    this.etiquetasVisibles = !this.etiquetasVisibles;
    if (!this.etiquetasCargadas) {
      this.etiquetasCargadas = true;
      this.loadEtiquetaTotales();
    }
  }

  private loadEtiquetaTotales() {
    const detalle$ = this.etiquetaGastoService
      .getDetalleEtiquetas(Number(this.idCentroCosto))
      .shareReplay(1);

    this.etiquetaDetalle$ = detalle$;
    this.etiquetaTotales$ = detalle$.map((filas) => {
      const totals: any = {};

      (filas || []).forEach((fila) => {
        if (!fila) {
          return;
        }

        const key = fila.nombreEtiqueta;
        if (!totals[key]) {
          totals[key] = {
            etiquetaId: fila.etiquetaId,
            nombreEtiqueta: fila.nombreEtiqueta,
            pendiente: 0,
            pagado: 0,
            total: 0,
            ingresos: 0,
            gastos: 0
          };
        }

        if (this.esIngreso(fila)) {
          // Se suman TODOS los estados de pago del ingreso (pagados + pendientes), no solo el último.
          totals[key].ingresos += this.montoIngreso(fila);
        } else {
          totals[key].pendiente += this.num(fila.pendiente);
          totals[key].pagado += this.num(fila.pagado);
          totals[key].total += this.num(fila.total);
          totals[key].gastos += this.num(fila.total);
        }
      });

      return Object.keys(totals)
        .map((key) => {
          const etiqueta = totals[key];
          etiqueta.utilidad = etiqueta.ingresos - etiqueta.gastos;
          etiqueta.utilidadMensual = this.duracion ? etiqueta.utilidad / Number(this.duracion) : 0;
          etiqueta.contratos = etiqueta.ingresos;
          etiqueta.iva = etiqueta.ingresos * 0.19;
          return etiqueta;
        })
        .sort((a, b) => a.nombreEtiqueta.localeCompare(b.nombreEtiqueta));
    });
  }

  private esIngreso(fila: any): boolean {
    const tipo = Number(fila.tipo);
    return tipo === 3 || tipo === 5;
  }

  /**
   * Monto de un ingreso: si el backend separa pagado/pendiente y `total` trae solo una parte
   * (ej. solo el último estado de pago), se usa pendiente + pagado.
   */
  private montoIngreso(fila: any): number {
    const total = this.num(fila.total);
    const suma = this.num(fila.pendiente) + this.num(fila.pagado);
    return Math.max(total, suma);
  }

  private num(value: any): number {
    const n = Number(value);
    return isNaN(n) ? 0 : n;
  }

  getTotalEtiquetas(etiquetas: any[] = []): number {
    return (etiquetas || []).reduce((acc, item) => acc + this.num(item.total), 0);
  }

  toggleEtiqueta(etiqueta: any) {
    if (!etiqueta) {
      return;
    }
    etiqueta.view = !etiqueta.view;
  }

  getDetallePorEtiqueta(etiqueta: any, filas: any[] = []): any[] {
    if (!etiqueta || !filas) {
      return [];
    }

    const resumen = {};

    (filas || []).filter((fila) => fila && fila.nombreEtiqueta === etiqueta.nombreEtiqueta && !this.esIngreso(fila)).forEach((fila) => {
      const key = fila.nombreTipoGasto || fila.tipoLabel || 'Otro';
      if (!resumen[key]) {
        resumen[key] = { label: key, total: 0 };
      }
      resumen[key].total += this.num(fila.total);
    });

    return Object.keys(resumen)
      .map((key) => resumen[key])
      .sort((a, b) => b.total - a.total);
  }

}
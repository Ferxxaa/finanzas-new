import { Component, Input, NgZone, OnInit } from '@angular/core';
import { Observable } from 'rxjs';
import { sOrdenComra } from '../../../../services/sOrdenComra.service';
import { ReporteDetalleTipoGastoEntity } from '../../../../models/reporteCentroCosto';
import { ReporteCentroCostoService } from '../../../../services/Nest/reporteCentroCostoConsolidado.service';
import { viewReportCentroCostoService } from '../../../../services/sViewReportCentroCosto.service';
import { viewCentroCostoService } from '../../../../services/sViewCentroCosto.service';
import { ResumenTipoGastoService } from '../../../../services/resumen-tipo-gasto.service';
import { etiquetaGastoService } from '../../../../services/sEtiquetaGasto.service';
import 'rxjs/add/observable/of';
import 'rxjs/add/observable/combineLatest';
import 'rxjs/add/operator/first';
import 'rxjs/add/operator/catch';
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
    private resumenTipoGastoService: ResumenTipoGastoService,
    private zone: NgZone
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
    const idCentro = Number(this.idCentroCosto);

    // Solo etiquetas que pertenecen a este centro de costo
    // combineLatest + first: el catálogo puede venir de Firestore (no se completa solo)
    const combinado$ = Observable.combineLatest(
      this.etiquetaGastoService.getDetalleEtiquetas(idCentro),
      this.etiquetaGastoService.getEtiquetasGastos().catch(() => Observable.of(null))
    ).first()
      .map(([filas, etiquetas]: any[]) => this.filtrarEtiquetasDelCentro(filas || [], etiquetas, idCentro));

    // Firestore responde fuera de la zona de Angular: se vuelve a entrar para que se pinte la tabla
    const detalle$ = new Observable<any[]>(obs => {
      const sub = combinado$.subscribe(
        v => this.zone.run(() => obs.next(v)),
        e => this.zone.run(() => obs.error(e)),
        () => this.zone.run(() => obs.complete())
      );
      return () => sub.unsubscribe();
    }).shareReplay(1);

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
          // Mismas fórmulas que la fila del centro de costo:
          // Total Contratos = ingresos, Contratos = neto (/1.19), IVA = neto * 0.19, Utilidad = Total Contratos - Gastado
          etiqueta.totalContratos = etiqueta.ingresos;
          etiqueta.contratos = etiqueta.ingresos / 1.19;
          etiqueta.iva = etiqueta.contratos * 0.19;
          etiqueta.utilidad = etiqueta.ingresos - etiqueta.gastos;
          etiqueta.porcentajeUtilidad = etiqueta.ingresos ? etiqueta.utilidad * 100 / etiqueta.ingresos : 0;
          etiqueta.utilidadMensual = this.duracion ? etiqueta.utilidad / Number(this.duracion) : 0;
          etiqueta.porcentajeUtilidadMensual = etiqueta.ingresos ? etiqueta.utilidadMensual * 100 / etiqueta.ingresos : 0;
          return etiqueta;
        })
        .sort((a, b) => a.nombreEtiqueta.localeCompare(b.nombreEtiqueta));
    });
  }

  /**
   * Deja solo las filas cuya etiqueta es de este centro de costo.
   * Las etiquetas sin centro asignado se mantienen. Si no se pudo cargar el catálogo, no se filtra.
   * Las filas descartadas quedan en consola (son movimientos etiquetados con una etiqueta de otro centro).
   */
  private filtrarEtiquetasDelCentro(filas: any[], etiquetas: any[], idCentro: number): any[] {
    if (!etiquetas || !etiquetas.length || !idCentro) {
      return filas;
    }

    const normal = (v: any) => String(v || '').trim().replace(/\s+/g, ' ').toUpperCase();
    const idsOtroCentro = {};
    const nombresOtroCentro = {};
    const idsPropios = {};
    const nombresPropios = {};

    etiquetas.forEach((e: any) => {
      if (!e) { return; }
      const id = e.idEtiqueta !== undefined ? e.idEtiqueta : (e.etiquetaId !== undefined ? e.etiquetaId : e.id);
      const nombre = normal(e.nombreEtiqueta);
      const centro = Number(e.idCentroCosto);
      if (!centro) { return; } // etiqueta sin centro: no se filtra
      if (centro === idCentro) {
        if (id !== undefined && id !== null) { idsPropios[String(id)] = true; }
        if (nombre) { nombresPropios[nombre] = true; }
      } else {
        if (id !== undefined && id !== null) { idsOtroCentro[String(id)] = true; }
        if (nombre) { nombresOtroCentro[nombre] = true; }
      }
    });

    const descartadas = [];
    const resultado = filas.filter((fila: any) => {
      if (!fila) { return false; }
      const id = fila.etiquetaId !== undefined ? fila.etiquetaId : fila.idEtiqueta;
      const nombre = normal(fila.nombreEtiqueta);
      const esPropia = (id !== undefined && id !== null && idsPropios[String(id)]) || nombresPropios[nombre];
      const esDeOtro = (id !== undefined && id !== null && idsOtroCentro[String(id)]) || nombresOtroCentro[nombre];
      if (!esPropia && esDeOtro) {
        descartadas.push(fila);
        return false;
      }
      return true;
    });

    if (descartadas.length) {
      console.warn('[Etiquetas] Movimientos de este centro con etiqueta de otro centro (no se muestran):');
      if (console.table) {
        console.table(descartadas.map((f: any) => ({
          etiqueta: f.nombreEtiqueta,
          tipoGasto: f.nombreTipoGasto || f.tipoLabel,
          total: this.num(f.total)
        })));
      }
    }

    return resultado;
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
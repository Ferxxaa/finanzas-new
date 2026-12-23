import { Component, Input, OnChanges, OnInit, SimpleChanges } from '@angular/core';
import { Observable } from 'rxjs';
import { ReporteCentroCostoService } from '../../../../services/Nest/reporteCentroCostoConsolidado.service';
import { contratoService } from '../../../../services/Nest/contratoService.service';
import { viewCentroCostoService } from '../../../../services/sViewCentroCosto.service';
import { environment } from '../../../../../environments/environment';
import { Contrato } from '../../../../models/nestContrato';
import 'rxjs/add/observable/of';
import 'rxjs/add/observable/forkJoin';
import 'rxjs/add/operator/map';
import 'rxjs/add/operator/catch';
import 'rxjs/add/observable/from';
import 'rxjs/add/operator/mergeMap';
import 'rxjs/add/operator/toArray';
import 'rxjs/add/operator/do';

/**
 * Máximo de centros de costo que se consultan al mismo tiempo.
 * Cada centro hace 3 llamadas (contratos + confirmados + pendientes); antes se lanzaban TODAS juntas
 * (3 x cantidad de centros) y eso saturaba el servidor.
 */
const CONSULTAS_SIMULTANEAS = 2;

/** Caché por centro de costo (compartido, dura CACHE_MS) para no volver a consultar al cambiar de área. */
const CACHE_MS = 5 * 60 * 1000;
const CACHE_DATOS_CC: { [idCentroCosto: number]: { contratos: number | null, gastado: number | null, hora: number } } = {};

@Component({
  selector: 'app-tabla-reporte-centro-costo',
  templateUrl: './tabla-reporte-centro-costo.component.html',
  styleUrls: ['./tabla-reporte-centro-costo.component.css'],
  providers: [
    ReporteCentroCostoService,
    contratoService,
    viewCentroCostoService
  ]
})
export class TablaReporteCentroCostoComponent implements OnInit, OnChanges {

  @Input() areaNegocio;

  desplegar$: Observable<any>;

  original;
  private initialized = false;
  private expandedItem: any;
  private requestId = 0;

  constructor(
    private reporteCentroCostoService: ReporteCentroCostoService,
    private contratoService: contratoService,
    private viewCentroCostoService: viewCentroCostoService
  ) { }

  ngOnInit() {
    this.initialized = true;
    this.loadReport();
    // Sin precarga de etiquetas: allRelationShip (~16 MB) se pide recién al desplegar un centro de costo.
  }

  ngOnChanges(cambio: SimpleChanges) {
    if (this.initialized && cambio.areaNegocio && !cambio.areaNegocio.firstChange) {
      this.loadReport();
    }
  }

  private loadReport() {
    const currentRequest = ++this.requestId;
    this.expandedItem = null;

    this.reporteCentroCostoService.getReporteCentroCostoConsolidado().subscribe(res => {
      if (currentRequest !== this.requestId) {
        return;
      }

      const filtered = this.filterByArea(res || []);

      if (!filtered.length) {
        this.desplegar$ = Observable.of([]);
        return;
      }

      const rows = filtered.map(item => this.getInitialRow(item));
      // Se muestran altiro con el valor del backend y se corrigen cuando llegan contratos y gastos.
      this.desplegar$ = Observable.of(rows);

      this.cargarDatosReales(rows).subscribe(rowsCorregidas => {
        if (currentRequest !== this.requestId) {
          return;
        }
        this.desplegar$ = Observable.of(rowsCorregidas);
      });
    });
  }

  /**
   * Corrige cada fila con:
   * - Total Contratos: mismo endpoint que el modal de contratos.
   * - Monto Gastado: mismo cálculo que /ViewCentroCosto (pagos confirmados + proyectados, bolsa incluida).
   */
  private cargarDatosReales(rows: any[]): Observable<any[]> {
    // De a pocos centros a la vez (CONSULTAS_SIMULTANEAS) y con caché, para no saturar el servidor
    return Observable.from(rows.map((row, indice) => ({ row, indice })))
      .mergeMap(({ row, indice }) => this.corregirFila(row).map(nueva => ({ nueva, indice })), CONSULTAS_SIMULTANEAS)
      .toArray()
      .map((resultados: any[]) => resultados
        .sort((a, b) => a.indice - b.indice)
        .map(r => r.nueva));
  }

  private corregirFila(row: any): Observable<any> {
    if (!row.idCentroCosto) {
      return Observable.of(row);
    }

    const id = Number(row.idCentroCosto);
    const enCache = CACHE_DATOS_CC[id];
    const datos$: Observable<any[]> = (enCache && (Date.now() - enCache.hora) < CACHE_MS)
      ? Observable.of([enCache.contratos, enCache.gastado])
      : Observable.forkJoin(this.getTotalContratos(id), this.getMontoGastado(id))
        .do(([contratos, gastado]: any[]) => {
          CACHE_DATOS_CC[id] = { contratos: contratos, gastado: gastado, hora: Date.now() };
        });

    return datos$.map(([totalContratos, montoGastado]: any[]) => {
      let nueva = { ...row };

      // Sin contratos en Nest: se deja el valor del backend para no romper centros históricos.
      if (totalContratos !== null) {
        nueva = { ...nueva, contratos: totalContratos, ingresos: totalContratos };
      }

      // Sin movimientos en la vista: se deja el valor del backend.
      if (montoGastado !== null) {
        nueva = { ...nueva, totalOrden: montoGastado, sumaEP: montoGastado };
      }

      return nueva;
    }).catch(() => Observable.of(row));
  }

  /** Total Contratos = suma exacta del modal de contratos (null si no hay) */
  private getTotalContratos(idCentroCosto: number): Observable<number | null> {
    return this.contratoService.getContratoByIdCentroCosto(idCentroCosto)
      .map((contratos: Contrato[]) => {
        // Solo contratos activos (los eliminados quedan con isActive = false)
        if (!contratos || !contratos.length) {
          return null;
        }
        const activos = contratos.filter(c => c && (c as any).isActive !== false);
        return activos.reduce((total, contrato) => {
          const monto = Number(contrato.monto);
          return total + (isNaN(monto) ? 0 : monto);
        }, 0);
      })
      .catch(() => Observable.of(null));
  }

  /**
   * Monto Gastado = Total pagos confirmados + Total pagos proyectados de /ViewCentroCosto
   * (incluye la proyección de bolsa, excluye anulados). null si no hay movimientos.
   */
  private getMontoGastado(idCentroCosto: number): Observable<number | null> {
    const lista = (obs: Observable<any>) => obs.catch(() => Observable.of([]));

    return Observable.forkJoin(
      lista(this.viewCentroCostoService.getViewCentroCostoByConfirmados(idCentroCosto)),
      lista(this.viewCentroCostoService.getViewCentroCostoByPendientes(idCentroCosto))
    ).map(([confirmados, pendientes]: any[]) => {
      const movimientos = (confirmados || []).concat(pendientes || [])
        .filter((m: any) => m && Number(m.estado) !== Number(environment.estadoEP.Anulado));

      if (!movimientos.length) {
        return null;
      }

      return movimientos.reduce((acc, m) => {
        const monto = Number(m.monto);
        return acc + (isNaN(monto) ? 0 : Math.abs(monto));
      }, 0);
    }).catch(() => Observable.of(null));
  }

  toggleItem(item: any) {
    if (!item || !item.idCentroCosto) {
      return;
    }

    if (this.expandedItem && this.expandedItem !== item) {
      this.expandedItem.view = false;
    }

    item.view = !item.view;
    this.expandedItem = item.view ? item : null;
  }

  private filterByArea(data: any[]): any[] {
    const areaId = Number(this.areaNegocio);
    if (!areaId) {
      return data;
    }

    return data.filter(item => item.idAreaNegocio === areaId ||
      (item.areaNegocio && item.areaNegocio.id === areaId));
  }

  private getFallbackMonto(item: any): number {
    return this.toNumber(item.totalOrden) || this.toNumber(item.sumaEP) || this.toNumber(item.total) || 0;
  }

  private getInitialRow(item: any): any {
    const total = this.getFallbackMonto(item);
    const ingresos = this.toNumber(item.contratos) || this.toNumber(item.ingresos) || 0;
    return { ...item, contratos: ingresos, totalOrden: total, sumaEP: total, ingresos: ingresos };
  }

  private toNumber(value: any): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const numberValue = Number(value);
    return isNaN(numberValue) ? null : numberValue;
  }

}
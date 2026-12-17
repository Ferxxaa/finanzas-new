import { Component, Input, OnChanges, OnInit, SimpleChanges } from '@angular/core';
import { Observable } from 'rxjs';
import { ReporteCentroCostoService } from '../../../../services/Nest/reporteCentroCostoConsolidado.service';
import { contratoService } from '../../../../services/Nest/contratoService.service';
import { viewCentroCostoService } from '../../../../services/sViewCentroCosto.service';
import { environment } from '../../../../../environments/environment';
import { Contrato } from '../../../../models/nestContrato';
import { etiquetaGastoService } from '../../../../services/sEtiquetaGasto.service';
import 'rxjs/add/observable/of';
import 'rxjs/add/observable/forkJoin';
import 'rxjs/add/operator/map';
import 'rxjs/add/operator/catch';

@Component({
  selector: 'app-tabla-reporte-centro-costo',
  templateUrl: './tabla-reporte-centro-costo.component.html',
  styleUrls: ['./tabla-reporte-centro-costo.component.css'],
  providers: [
    ReporteCentroCostoService,
    contratoService,
    viewCentroCostoService,
    etiquetaGastoService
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
    private viewCentroCostoService: viewCentroCostoService,
    private etiquetaGastoService: etiquetaGastoService
  ) { }

  ngOnInit() {
    this.initialized = true;
    this.loadReport();
    // Las etiquetas del detalle usan datos pesados (allRelationShip ~16 MB):
    // se empiezan a bajar al abrir la pantalla, así al desplegar un centro de costo ya están.
    this.etiquetaGastoService.precargarDetalleEtiquetas();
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
    const requests = rows.map(row => {
      if (!row.idCentroCosto) {
        return Observable.of(row);
      }

      return Observable.forkJoin(
        this.getTotalContratos(row.idCentroCosto),
        this.getMontoGastado(row.idCentroCosto)
      ).map(([totalContratos, montoGastado]: any[]) => {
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
    });

    return Observable.forkJoin(requests);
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
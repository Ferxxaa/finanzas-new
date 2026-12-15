import { Component, Input, OnChanges, OnInit, SimpleChanges } from '@angular/core';
import { Observable } from 'rxjs';
import { ReporteCentroCostoService } from '../../../../services/Nest/reporteCentroCostoConsolidado.service';
import { contratoService } from '../../../../services/Nest/contratoService.service';
import { Contrato } from '../../../../models/nestContrato';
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
    contratoService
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
    private contratoService: contratoService
  ) { }

  ngOnInit() {
    this.initialized = true;
    this.loadReport();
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
      // Se muestran altiro con el valor del backend y se corrigen cuando llegan los contratos.
      this.desplegar$ = Observable.of(rows);

      this.cargarContratosReales(rows).subscribe(rowsCorregidas => {
        if (currentRequest !== this.requestId) {
          return;
        }
        this.desplegar$ = Observable.of(rowsCorregidas);
      });
    });
  }

  /**
   * Usa el mismo endpoint que el modal de contratos para que ambas pantallas cuadren.
   * `ingresos` = Total Contratos (igual al total del modal); el template saca
   * Contratos (/1.19) e IVA a partir de ese valor.
   */
  private cargarContratosReales(rows: any[]): Observable<any[]> {
    const requests = rows.map(row => {
      if (!row.idCentroCosto) {
        return Observable.of(row);
      }

      return this.contratoService.getContratoByIdCentroCosto(row.idCentroCosto)
        .map((contratos: Contrato[]) => {
          if (!contratos || !contratos.length) {
            // Sin contratos en Nest: se deja el valor del backend para no romper centros históricos.
            return row;
          }

          // Total Contratos = suma exacta del modal de contratos.
          const totalContratos = contratos.reduce((total, contrato) => {
            const monto = Number(contrato.monto);
            return total + (isNaN(monto) ? 0 : monto);
          }, 0);

          return { ...row, contratos: totalContratos, ingresos: totalContratos };
        })
        .catch(() => Observable.of(row));
    });

    return Observable.forkJoin(requests);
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
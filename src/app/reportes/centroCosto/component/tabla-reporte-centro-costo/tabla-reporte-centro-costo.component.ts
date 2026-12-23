import { Component, Input, OnChanges, OnInit, SimpleChanges } from '@angular/core';
import { Observable } from 'rxjs';
import { ReporteCentroCostoService } from '../../../../services/Nest/reporteCentroCostoConsolidado.service';
import { contratoService } from '../../../../services/Nest/contratoService.service';
import { viewCentroCostoService } from '../../../../services/sViewCentroCosto.service';
import { centroCostoService } from '../../../../services/sCentroCostoNest.service';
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

/** Resultado de una consulta. ok = false: falló, y no se puede mostrar un total a medias. */
interface Resultado {
  ok: boolean;
  valor: number | null;
}

interface ResultadoGasto extends Resultado {
  antigua: string | null;
  nueva: string | null;
}

interface DatosCentro {
  contratos: Resultado;
  gastado: ResultadoGasto;
  hora: number;
}

/** Caché por centro de costo (compartido, dura CACHE_MS) para no volver a consultar al cambiar de área. */
const CACHE_MS = 5 * 60 * 1000;
const CACHE_DATOS_CC: { [idCentroCosto: number]: DatosCentro } = {};

@Component({
  selector: 'app-tabla-reporte-centro-costo',
  templateUrl: './tabla-reporte-centro-costo.component.html',
  styleUrls: ['./tabla-reporte-centro-costo.component.css'],
  providers: [
    ReporteCentroCostoService,
    contratoService,
    viewCentroCostoService,
    centroCostoService
  ]
})
export class TablaReporteCentroCostoComponent implements OnInit, OnChanges {

  @Input() areaNegocio;

  desplegar$: Observable<any>;

  original;

  /** true cuando v1/reporteCentroCosto falla y la tabla se arma con los centros de costo */
  provisorio = false;
  /** true cuando tampoco se pudo obtener la lista de centros de costo */
  errorCarga = false;
  cargados = 0;
  totalCentros = 0;

  private initialized = false;
  private expandedItem: any;
  private requestId = 0;

  constructor(
    private reporteCentroCostoService: ReporteCentroCostoService,
    private contratoService: contratoService,
    private viewCentroCostoService: viewCentroCostoService,
    private centroCostoService: centroCostoService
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
    this.errorCarga = false;
    this.cargados = 0;
    this.totalCentros = 0;

    this.obtenerFilas().subscribe(({ filas, provisorio }) => {
      if (currentRequest !== this.requestId) {
        return;
      }

      this.provisorio = provisorio;
      const rows = this.filterByArea(filas);

      if (!rows.length) {
        this.desplegar$ = Observable.of([]);
        return;
      }

      this.totalCentros = rows.length;
      // Se muestran altiro y se corrigen cuando llegan contratos y gastos.
      this.desplegar$ = Observable.of(rows);

      this.cargarDatosReales(rows, currentRequest).subscribe(rowsCorregidas => {
        if (currentRequest !== this.requestId) {
          return;
        }
        this.desplegar$ = Observable.of(rowsCorregidas);
      });
    }, err => {
      if (currentRequest !== this.requestId) {
        return;
      }
      console.error('No se pudo cargar el consolidado', err);
      this.provisorio = false;
      this.errorCarga = true;
      this.desplegar$ = Observable.of([]);
    });
  }

  /** Usa el reporte del backend y, si falla, arma las filas con la lista de centros de costo. */
  private obtenerFilas(): Observable<{ filas: any[], provisorio: boolean }> {
    return this.reporteCentroCostoService.getReporteCentroCostoConsolidado()
      .map(res => ({ filas: (res || []).map(item => this.getInitialRow(item)), provisorio: false }))
      .catch(err => {
        console.warn('v1/reporteCentroCosto no responde, se arma con los centros de costo', err);
        return this.getTodosLosCentros()
          .map(centros => ({ filas: centros.map(c => this.getFilaProvisoria(c)), provisorio: true }));
      });
  }

  /**
   * Junta las tres listas de centros de costo sin repetir, porque cada endpoint puede traer centros distintos.
   * Si falla alguna se usan las otras; si fallan todas, se informa el error.
   */
  private getTodosLosCentros(): Observable<any[]> {
    const lista = (obs: Observable<any>) => obs.catch(() => Observable.of(null));

    return Observable.forkJoin(
      lista(this.centroCostoService.getCentroCostoWithParentFull()),
      lista(this.centroCostoService.getCentroCostoWithParent()),
      lista(this.centroCostoService.getCentroCosto())
    ).map((listas: any[]) => {
      if (listas.every(l => !l)) {
        throw new Error('No respondió ninguna lista de centros de costo');
      }

      const porId: { [id: number]: any } = {};
      listas.forEach(l => (l || []).forEach(c => {
        if (!c || !c.idCentroCosto) {
          return;
        }
        const previo = porId[c.idCentroCosto];
        // Se prefiere la versión que trae el área de negocio
        if (!previo || (!previo.areaNegocio && c.areaNegocio)) {
          porId[c.idCentroCosto] = c;
        }
      }));

      const centros = Object.keys(porId).map(id => porId[id]);
      console.log('Centros de costo | allParentFull, allParent, all:',
        listas.map(l => l ? l.length : 'error').join(', '), '| total sin repetir:', centros.length);
      return centros;
    });
  }

  /** Misma forma de fila que lee el pipe concatHistoricos. Lo que falta se marca, no se muestra como $0. */
  private getFilaProvisoria(centro: any): any {
    const area = centro.areaNegocio;
    const areaEsObjeto = area && typeof area === 'object';
    const idArea = Number(areaEsObjeto ? area.idAreaNegocio : area) || Number(centro.idAreaNegocio) || null;
    const nombreArea = areaEsObjeto ? area.nombreAreaNegocio : null;

    return {
      idCentroCosto: centro.idCentroCosto,
      nombreCentroCosto: centro.nombreCentroCosto,
      letras: centro.letras,
      fondo: centro.fondo,
      idAreaNegocio: idArea,
      nombreAreaNegocio: nombreArea,
      fechaInicio: centro.fechaInicio || null,
      fechaTermino: centro.fechaTermino || null,
      inicio: null,
      termino: null,
      meses: this.getMeses(centro.fechaInicio, centro.fechaTermino),
      contratos: 0,
      totalConBolsa: 0,
      ivaCredito: 0,
      ivaCreditoPorcentaje: 0,
      provisorio: true,
      sinIvaCredito: true,
      sinContratos: true,
      sinGasto: true
    };
  }

  /**
   * Corrige cada fila con:
   * - Total Contratos: mismo endpoint que el modal de contratos.
   * - Monto Gastado: mismo cálculo que /ViewCentroCosto (pagos confirmados + proyectados, bolsa incluida).
   */
  private cargarDatosReales(rows: any[], request: number): Observable<any[]> {
    // De a pocos centros a la vez (CONSULTAS_SIMULTANEAS) y con caché, para no saturar el servidor
    return Observable.from(rows.map((row, indice) => ({ row, indice })))
      .mergeMap(({ row, indice }) => this.corregirFila(row).map(nueva => ({ nueva, indice })), CONSULTAS_SIMULTANEAS)
      .do(() => {
        if (request === this.requestId) {
          this.cargados++;
        }
      })
      .toArray()
      .map((resultados: any[]) => resultados
        .sort((a, b) => a.indice - b.indice)
        .map(r => r.nueva));
  }

  private corregirFila(row: any): Observable<any> {
    if (!row.idCentroCosto) {
      return Observable.of(row);
    }

    return this.getDatosCentro(Number(row.idCentroCosto))
      .map(datos => row.provisorio ? this.completarProvisoria(row, datos) : this.corregirDelBackend(row, datos))
      .catch(() => Observable.of(row));
  }

  private getDatosCentro(id: number): Observable<DatosCentro> {
    const enCache = CACHE_DATOS_CC[id];
    if (enCache && (Date.now() - enCache.hora) < CACHE_MS) {
      return Observable.of(enCache);
    }

    return Observable.forkJoin(this.getTotalContratos(id), this.getMontoGastado(id))
      .map(([contratos, gastado]: any[]) => ({ contratos, gastado, hora: Date.now() } as DatosCentro))
      .do(datos => {
        // Una consulta fallida no se guarda, para reintentarla la próxima vez
        if (datos.contratos.ok && datos.gastado.ok) {
          CACHE_DATOS_CC[id] = datos;
        }
      });
  }

  /** Fila del reporte: si no hay dato o la consulta falló, se deja el valor del backend. */
  private corregirDelBackend(row: any, { contratos, gastado }: DatosCentro): any {
    let nueva = { ...row };
    if (contratos.ok && contratos.valor !== null) {
      nueva = { ...nueva, contratos: contratos.valor, ingresos: contratos.valor };
    }
    if (gastado.ok && gastado.valor !== null) {
      // concatHistoricos lee primero totalConBolsa: sin él ganaba el total del backend y no se aplicaba la corrección
      nueva = { ...nueva, totalOrden: gastado.valor, sumaEP: gastado.valor, totalConBolsa: gastado.valor };
    }
    return nueva;
  }

  private completarProvisoria(row: any, { contratos, gastado }: DatosCentro): any {
    return {
      ...row,
      // Manda la fecha del centro de costo; si no tiene, se usa la del primer y último pago
      inicio: gastado.antigua,
      termino: gastado.nueva,
      meses: this.getMeses(row.fechaInicio || gastado.antigua, row.fechaTermino || gastado.nueva),
      contratos: contratos.valor || 0,
      totalConBolsa: gastado.valor || 0,
      sinContratos: !contratos.ok,
      sinGasto: !gastado.ok
    };
  }

  /** Total Contratos = suma exacta del modal de contratos (valor null si no hay) */
  private getTotalContratos(idCentroCosto: number): Observable<Resultado> {
    return this.contratoService.getContratoByIdCentroCosto(idCentroCosto)
      .map((contratos: Contrato[]) => {
        if (!contratos || !contratos.length) {
          return { ok: true, valor: null };
        }
        // Solo contratos activos (los eliminados quedan con isActive = false)
        const activos = contratos.filter(c => c && (c as any).isActive !== false);
        const valor = activos.reduce((total, contrato) => {
          const monto = Number(contrato.monto);
          return total + (isNaN(monto) ? 0 : monto);
        }, 0);
        return { ok: true, valor };
      })
      .catch(() => Observable.of({ ok: false, valor: null }));
  }

  /**
   * Monto Gastado = Total pagos confirmados + Total pagos proyectados de /ViewCentroCosto
   * (incluye la proyección de bolsa, excluye anulados). valor null si no hay movimientos.
   * Si falla cualquiera de las dos consultas queda ok = false: nunca se entrega un total a medias.
   */
  private getMontoGastado(idCentroCosto: number): Observable<ResultadoGasto> {
    return Observable.forkJoin(
      this.viewCentroCostoService.getViewCentroCostoByConfirmados(idCentroCosto),
      this.viewCentroCostoService.getViewCentroCostoByPendientes(idCentroCosto)
    ).map(([confirmados, pendientes]: any[]) => {
      const movimientos = (confirmados || []).concat(pendientes || [])
        .filter((m: any) => m && Number(m.estado) !== Number(environment.estadoEP.Anulado));

      if (!movimientos.length) {
        return { ok: true, valor: null, antigua: null, nueva: null };
      }

      const valor = movimientos.reduce((acc, m) => {
        const monto = Number(m.monto);
        return acc + (isNaN(monto) ? 0 : Math.abs(monto));
      }, 0);

      const fechas = movimientos
        .filter(m => m.fechaPago && !isNaN(new Date(m.fechaPago).getTime()))
        .map(m => m.fechaPago)
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

      return {
        ok: true,
        valor,
        antigua: fechas.length ? fechas[0] : null,
        nueva: fechas.length ? fechas[fechas.length - 1] : null
      };
    }).catch(() => Observable.of({ ok: false, valor: null, antigua: null, nueva: null }));
  }

  /** Meses entre dos fechas, contando el mes de inicio y el de término */
  private getMeses(antigua: any, nueva: any): number {
    const inicio = new Date(antigua);
    const termino = new Date(nueva);
    if (!antigua || !nueva || isNaN(inicio.getTime()) || isNaN(termino.getTime())) {
      return 0;
    }
    const meses = (termino.getFullYear() - inicio.getFullYear()) * 12 + termino.getMonth() - inicio.getMonth() + 1;
    return Math.max(meses, 0);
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
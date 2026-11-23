import { Component, OnInit, OnDestroy, Output, EventEmitter } from "@angular/core";
import { sCentroCosto } from "../../../services/sCentroCosto.service";
import { sBolsas } from "../../../services/sBolsas.service";

/**
 * Caché a nivel de módulo: sobrevive aunque el popup se cierre y se vuelva a abrir.
 * Al reabrir se muestra al tiro lo último que se calculó y se actualiza por detrás.
 */
let cacheBolsas: { filas: Array<any>; fecha: number } | null = null;
/** Si el caché tiene menos de esto, ni siquiera se vuelve a consultar. */
const VIGENCIA_CACHE_MS = 2 * 60 * 1000;

@Component({
  selector: "app-view-bolsas",
  templateUrl: "./view-bolsas.component.html",
  styleUrls: ["./view-bolsas.component.css"],
  providers: [sCentroCosto, sBolsas],
})
export class ViewBolsasComponent implements OnInit, OnDestroy {
  @Output() cerrar = new EventEmitter();

  /** true solo mientras no hay nada que mostrar (primera carga sin caché). */
  loading: boolean;
  /** true mientras se consultan las bolsas (con datos ya a la vista). */
  actualizando: boolean;
  centroCostoBolsas: Array<any>;

  /** Progreso de la carga: respuestas recibidas / total de sub-centros. */
  completadas: number = 0;
  totalConsultas: number = 0;
  /** Fecha de los datos que se están mostrando. */
  fechaDatos: Date | null = null;

  private suscripciones: Array<any> = [];
  private destruido: boolean = false;

  constructor(private _sCentroCosto: sCentroCosto, private _sBolsas: sBolsas) {
    this.loading = true;
    this.actualizando = false;
    this.centroCostoBolsas = [];
  }

  ngOnInit() {
    if (cacheBolsas) {
      // Se muestra al tiro lo que ya se había calculado
      this.centroCostoBolsas = cacheBolsas.filas;
      this.fechaDatos = new Date(cacheBolsas.fecha);
      this.loading = false;
      if (Date.now() - cacheBolsas.fecha < VIGENCIA_CACHE_MS) { return; }
    }
    this.traeCentros();
  }

  ngOnDestroy() {
    this.destruido = true;
    this.cancelarConsultas();
  }

  private cancelarConsultas() {
    this.suscripciones.forEach(s => { try { s.unsubscribe(); } catch (e) { } });
    this.suscripciones = [];
  }

  /** Botón "Actualizar": vuelve a consultar aunque el caché esté vigente. */
  actualizar() {
    if (this.actualizando) { return; }
    this.traeCentros();
  }

  /**
   * Trae los centros y lanza TODAS las consultas de bolsas en paralelo.
   * - Sin caché: las filas van apareciendo a medida que llegan (en el orden de los centros, no en el de llegada).
   * - Con caché: se sigue mostrando el caché y se reemplaza de una vez al terminar (sin parpadeo).
   * - Termina cuando respondieron todas (o fallaron), no cuando llega "la última de la lista".
   */
  traeCentros() {
    this.cancelarConsultas();
    const habiaDatos = this.centroCostoBolsas.length > 0;
    this.actualizando = true;
    this.completadas = 0;
    this.totalConsultas = 0;

    this._sCentroCosto.fetchCentroCosto().then((centrosCosto: Array<any>) => {
      if (this.destruido) { return; }

      const tareas: Array<{ centro: any; subCentro: any }> = [];
      (centrosCosto || []).forEach(centro => {
        (centro.subCentroCosto || []).forEach(subCentro => tareas.push({ centro, subCentro }));
      });

      this.totalConsultas = tareas.length;
      if (!tareas.length) {
        this.terminar([]);
        return;
      }

      const filas: Array<any> = new Array(tareas.length);
      const listas: boolean[] = new Array(tareas.length);

      const registrar = (i: number, fila: any) => {
        if (listas[i] || this.destruido) { return; }
        listas[i] = true;
        filas[i] = fila;
        this.completadas++;
        if (!habiaDatos) {
          // Primera carga: se va mostrando lo que llega, respetando el orden
          this.centroCostoBolsas = filas.filter(f => !!f);
          this.loading = false;
        }
        if (this.completadas === tareas.length) {
          this.terminar(filas.filter(f => !!f));
        }
      };

      tareas.forEach((t, i) => {
        const { nombre } = t.subCentro;
        const sub = this._sBolsas
          .getBolsasIdCentroCosto(t.centro._id, t.subCentro.nombre)
          .subscribe(
            (bolsas) => registrar(i, { nombre, ...t.subCentro, ...this.retValorBolsas(bolsas || []) }),
            () => registrar(i, { nombre, ...t.subCentro, ...this.retValorBolsas([]), conError: true })
          );
        this.suscripciones.push(sub);
      });
    }).catch(() => {
      if (this.destruido) { return; }
      this.actualizando = false;
      this.loading = false;
    });
  }

  private terminar(filas: Array<any>) {
    this.centroCostoBolsas = filas;
    this.loading = false;
    this.actualizando = false;
    const ahora = Date.now();
    this.fechaDatos = new Date(ahora);
    cacheBolsas = { filas, fecha: ahora };
  }

  /** Fila de totales al pie de la tabla. */
  get totales(): any {
    const t = { generales: 0, manoObra: 0, materiales: 0, imposiciones: 0, iva: 0, total: 0 };
    (this.centroCostoBolsas || []).forEach(b => {
      t.generales += b.generales || 0;
      t.manoObra += b.manoObra || 0;
      t.materiales += b.materiales || 0;
      t.imposiciones += b.imposiciones || 0;
      t.iva += b.iva || 0;
      t.total += b.total || 0;
    });
    return t;
  }

  get hayErrores(): boolean {
    return (this.centroCostoBolsas || []).some(b => b.conError);
  }

  trackByNombre(index: number, b: any) {
    return b ? (b._id || b.nombre || index) : index;
  }

  retValorBolsas(bolsas) {
    let generales: number = 0,
      manoObra: number = 0,
      materiales: number = 0,
      imposiciones: number = 0,
      iva: number = 0,
      total: number = 0;
    bolsas.forEach((bolsa) => {
      switch (bolsa.tipoBolsa) {
        case 1:
          generales = this.retTotalPorTipoBolsa(bolsa.pagos);
          break;
        case 2:
          manoObra = this.retTotalPorTipoBolsa(bolsa.pagos);
          break;
        case 3:
          materiales = this.retTotalPorTipoBolsa(bolsa.pagos);
          break;
        case 4:
          imposiciones = this.retTotalPorTipoBolsa(bolsa.pagos);
          break;
        case 5:
          iva = this.retTotalPorTipoBolsa(bolsa.pagos);
          break;
      }
    });
    total = generales + manoObra + materiales + imposiciones + iva;
    return { generales, manoObra, materiales, imposiciones, iva, total };
  }

  retTotalPorTipoBolsa(pagos: Array<any>) {
    let total: number = 0;
    (pagos || []).forEach((pago) => {
      total += (pago.monto || 0) - (pago.gastado || 0);
    });
    return total;
  }

  cancelar() {
    this.cerrar.emit();
  }
}
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { of } from 'rxjs/observable/of';
import { centroCostoService } from '../../../services/sCentroCostoNest.service';
import { sOrdenComra } from '../../../services/sOrdenComra.service';
import { sCierre } from '../../../services/sCierre.service';
import { SCuentaCorrienteService } from '../../../services/s-cuenta-corriente.service';
import { environment } from '../../../../environments/environment';
import { forkJoin } from 'rxjs/observable/forkJoin';

@Component({
  selector: 'app-contenedor-cierre',
  templateUrl: './contenedor-cierre.component.html',
  styleUrls: ['./contenedor-cierre.component.css'],
  providers: [
    centroCostoService,
    sOrdenComra,
    sCierre,
    SCuentaCorrienteService
  ]
})
export class ContenedorCierreComponent implements OnInit, OnDestroy {

  mostrarGrafico = false;

  totales: any[];
  cierresHistoricos: any[] = [];
  centrosSeleccionados: string[] = [];

  /** Estado de carga de los totales y del histórico (para el spinner y los avisos). */
  cargandoTotales = false;
  cargandoCierres = false;
  errorTotales: string = null;
  errorCierres: string = null;

  private totalesSub: Subscription;
  private cierresSub: Subscription;

  constructor(
    private CentroCosto: centroCostoService,
    private OrdenCompra: sOrdenComra,
    private Cierre: sCierre,
    private CuentaCorriente: SCuentaCorrienteService
  ) { }

  ngOnInit() {
    this.cargarTotales();
    this.cargarCierres();
  }

  ngOnDestroy() {
    if (this.totalesSub) {
      this.totalesSub.unsubscribe();
    }

    if (this.cierresSub) {
      this.cierresSub.unsubscribe();
    }
  }

  /** Primera carga: todavía no hay nada que mostrar. */
  get cargandoInicial(): boolean {
    return !this.totales && this.cargandoTotales;
  }

  /** Recarga con datos ya en pantalla (después de un cierre o con "Reintentar"). */
  get actualizando(): boolean {
    return !!this.totales && (this.cargandoTotales || this.cargandoCierres);
  }

  /**
   * Se dispara cuando cierre-anual termina un cierre.
   * Se recarga el histórico Y los totales, porque el cierre puede cambiar los montos por centro.
   * Los paneles siguen visibles con los datos anteriores mientras llega lo nuevo.
   */
  onCierreRealizado() {
    this.cargarCierres();
    this.cargarTotales();
  }

  /** Botón "Reintentar" de los avisos de error / "Actualizar" del encabezado. */
  recargarTodo() {
    this.cargarTotales();
    this.cargarCierres();
  }

  selectCentro(centros: string[]) {
    this.centrosSeleccionados = centros ? centros.slice() : [];
  }

  private cargarCierres() {
    if (this.cierresSub) {
      this.cierresSub.unsubscribe();
    }

    this.cargandoCierres = true;
    this.errorCierres = null;
    this.cierresSub = this.Cierre.getCierre().subscribe(
      (cierres: any[]) => {
        this.cierresHistoricos = cierres || [];
        this.cargandoCierres = false;
      },
      (error: any) => {
        console.error('No se pudo cargar el histórico de cierres:', error);
        this.cargandoCierres = false;
        this.errorCierres = 'No se pudo cargar el histórico de cierres.';
      }
    );
  }

  private cargarTotales() {
    if (this.totalesSub) {
      this.totalesSub.unsubscribe();
    }

    this.cargandoTotales = true;
    this.errorTotales = null;
    this.totalesSub = this.CentroCosto.getCentroCostoWithParentFull()
      .pipe(
        map((centros: any[]) => (centros || []).filter(centro => centro.isActive)),
        // Cuenta corriente actual (backend Nest, la de la pantalla Cuenta Corriente) + la antigua (API node).
        // La antigua solo se usa para los períodos anteriores al backend nuevo (centros cerrados 2018-2021).
        switchMap((centros: any[]) => forkJoin(
          this.CuentaCorriente.getCuentaCorrienteConfirmados(),
          this.CuentaCorriente.getCuentaCorrientePendientes(),
          this.OrdenCompra.getCuentaCorriente().pipe(catchError(() => of([])))
        ).pipe(map(([confirmados, pendientes, antigua]: any[]) =>
          this.buildTotales(centros, (confirmados || []).concat(pendientes || []), antigua || []))))
      )
      .subscribe(
        totales => {
          this.totales = totales;
          this.cargandoTotales = false;
        },
        (error: any) => {
          console.error('No se pudieron cargar los totales por centro de costo:', error);
          this.cargandoTotales = false;
          this.errorTotales = 'No se pudieron cargar los totales por centro de costo.';
        }
      );
  }

  /**
   * Arma una fila por centro de costo activo con el total de sus egresos:
   *   total = egresos antiguos (API node) ANTERIORES al primer movimiento del backend nuevo
   *         + todos los egresos del backend nuevo (Nest).
   * Así los centros que solo tienen datos antiguos (cerrados 2018-2021) mantienen su total y su %,
   * y los centros actuales no cuentan dos veces el mismo período.
   * Egresos nuevos = OC, OP, egresos directos y caja chica (environment.tiposOC); antiguos = ingresoEgreso 1.
   */
  private buildTotales(centrosCosto: any[], cuentaCorriente: any[], cuentaCorrienteAntigua: any[]): any[] {
    const tipos: any = (environment as any).tiposOC || {};
    const tiposEgreso = [tipos.ordenCompra, tipos.ordenPedido, tipos.egreso, tipos.cajaChica]
      .filter(v => v !== undefined && v !== null)
      .map(v => Number(v));

    const porNombre: { [nombre: string]: any[] } = {};
    const montoPorNombre: { [nombre: string]: number } = {};
    let inicioNuevo: string = null;

    const sumar = (nombre: string, monto: number) => {
      montoPorNombre[nombre] = (montoPorNombre[nombre] || 0) + Math.abs(monto || 0);
    };

    // 1. Backend nuevo
    cuentaCorriente.forEach(movimiento => {
      if (!movimiento || !movimiento.nombreCentroCosto) {
        return;
      }
      if (tiposEgreso.length && tiposEgreso.indexOf(Number(movimiento.tipoOC)) < 0) {
        return;
      }
      const fecha = this.fechaSoloDia(movimiento.fechaPago);
      if (fecha && (!inicioNuevo || fecha < inicioNuevo)) {
        inicioNuevo = fecha;
      }
      const nombre = this.normalizarNombre(movimiento.nombreCentroCosto);
      (porNombre[nombre] = porNombre[nombre] || []).push(movimiento);
      sumar(nombre, this.getMontoMovimiento(movimiento));
    });

    // 2. Backend antiguo: solo lo anterior al inicio del nuevo
    cuentaCorrienteAntigua.forEach(movimiento => {
      if (!movimiento || !movimiento.subCentro || movimiento.ingresoEgreso != 1) {
        return;
      }
      const fecha = this.fechaSoloDia(movimiento.fecha);
      if (inicioNuevo && (!fecha || fecha >= inicioNuevo)) {
        return;
      }
      const nombre = this.normalizarNombre(movimiento.subCentro.nombre);
      (porNombre[nombre] = porNombre[nombre] || []).push(movimiento);
      sumar(nombre, this.getMontoMovimiento(movimiento));
    });

    return centrosCosto.map(centro => {
      const nombre = this.normalizarNombre(centro.nombreCentroCosto);
      return {
        nombre: centro.nombreCentroCosto,
        fondo: centro.fondo,
        letras: centro.letras,
        totalCentro: Math.ceil(montoPorNombre[nombre] || 0),
        movimientos: porNombre[nombre] || []
      };
    });
  }

  /** 'YYYY-MM-DD' de una fecha (string ISO o Date); null si no se reconoce. */
  private fechaSoloDia(valor: any): string {
    if (!valor) {
      return null;
    }
    if (valor instanceof Date) {
      return isNaN(valor.getTime()) ? null : valor.toISOString().split('T')[0];
    }
    const texto = String(valor).split('T')[0];
    return /^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : null;
  }

  /** Id del centro de costo, venga como venga (Mongo `_id`, `id` o `idCentroCosto`). */
  private getIdCentro(obj: any): string {
    if (!obj) {
      return '';
    }
    const id = obj.idCentroCosto || obj._id || obj.id;
    return id ? String(id) : '';
  }

  /** Nombre comparable: sin espacios de más ni diferencias de mayúsculas/tildes. */
  private normalizarNombre(nombre: any): string {
    return String(nombre || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
  }

  private getMontoMovimiento(movimiento: any): number {
    if (!movimiento) {
      return 0;
    }

    return Number(movimiento.monto || movimiento.costo) || 0;
  }

}
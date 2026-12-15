import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { Observable } from 'rxjs';
import { forkJoin } from 'rxjs/observable/forkJoin';
import { of } from 'rxjs/observable/of';
import { catchError, map, mergeMap, take } from 'rxjs/operators';
import { sOrdenComra } from '../../../services/sOrdenComra.service';
import { sOrdenPedido } from '../../../services/sOrdenPedido.service';
import { sCierre } from '../../../services/sCierre.service';
import { SCuentaCorrienteService } from '../../../services/s-cuenta-corriente.service';
import { environment } from '../../../../environments/environment';

declare var $: any;
declare var Swal: any;

interface CentroCostoItem {
  nombre: string;
  fondo: string;
  letras: string;
}

interface ResumenCentro {
  porcentaje: number;
  texto: string;
}

interface EstilosCentro {
  card: any;
  icon: any;
  text: any;
  meta: any;
  track: any;
  progress: any;
}

@Component({
  selector: 'app-cierre-anual',
  templateUrl: './cierre-anual.component.html',
  styleUrls: ['./cierre-anual.component.css'],
  providers: [
    sOrdenComra,
    sOrdenPedido,
    sCierre,
    SCuentaCorrienteService
  ]
})
export class CierreAnualComponent implements OnInit, OnChanges {

  @Input() totales: any[];
  @Input() cierres: any[];

  @Output() reload = new EventEmitter<any>();
  @Output() selectCentro = new EventEmitter<string[]>();

  agno: number;
  agnosDisponibles: number[];
  tiposCierre = [
    { value: 'directo', label: 'Directo', description: 'Cierra el centro completo en una sola accion.' },
    { value: 'etapas', label: 'Por etapas', description: 'Organiza el cierre en varias etapas antes de concluirlo.' }
  ];
  cantidadEtapasOpciones = [2, 3, 4, 5, 6];

  centrosCostoItems: CentroCostoItem[] = [];
  cerrar: string[] = [];
  fechaCorte: string = null;
  tipoCierre: string = null;
  cantidadEtapas: number = null;
  etapasCierre: any[] = [];
  cierresHistoricos: any[] = [];
  agnoUltimoCierrePorCentro: { [key: string]: number } = {};

  loading = false;

  /** Si es true, también se cierran los pagos del período que aún no están pagados (comportamiento antiguo). */
  incluirPendientes = false;
  /** Vista previa del cierre (se arma al apretar "Revisar cierre"); null = cerrada. */
  previewCierre: any = null;
  /** Muestra/oculta la lista de pendientes dentro de la vista previa. */
  verPendientesPreview = false;

  // ---- Lista de centros: búsqueda, filtro, orden y forma de ver ----
  filtroCentroTexto = '';
  /** todos | sin = sin cierre registrado | parcial = con cierre bajo 100% | completo = 100% */
  filtroEstadoCentro: 'todos' | 'sin' | 'parcial' | 'completo' = 'todos';
  ordenCentros: 'nombre' | 'porcentaje-desc' | 'porcentaje-asc' = 'nombre';
  /** lista = filas compactas (por defecto) | tarjetas = vista anterior */
  vistaCentros: 'lista' | 'tarjetas' = this.leerVistaCentros();
  /** true = se está cambiando el centro (el paso 1 se muestra abierto aunque ya haya uno elegido). */
  editandoCentro = false;
  private centrosFiltradosKey: string = null;
  private centrosFiltradosValor: CentroCostoItem[] = [];

  /** Porcentaje y texto por centro, precalculados cuando cambian cierres o totales. */
  private resumenPorCentro: { [key: string]: ResumenCentro } = {};
  /** Estilos por centro + estado activo, para no recalcular colores en cada ciclo. */
  private estilosCache: { [key: string]: EstilosCentro } = {};
  /** Sube cada vez que se recalculan los porcentajes (invalida la lista filtrada). */
  private versionResumen = 0;

  constructor(
    private OrdenCompra: sOrdenComra,
    private OrdenPedido: sOrdenPedido,
    private Cierre: sCierre,
    private CuentaCorriente: SCuentaCorrienteService
  ) {
    this.agnosDisponibles = this.buildAgnosDisponibles();
    this.resetFormulario();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes.cierres) {
      this.cierresHistoricos = this.cierres || [];
    }

    if (changes.totales) {
      this.centrosCostoItems = this.buildCentrosCostoItems();
      this.estilosCache = {};
    }

    if (changes.cierres || changes.totales) {
      this.rebuildResumenCentros();
    }
  }

  ngOnInit() {
    this.setAgnoDefault();
  }

  // ---------------------------------------------------------------------------
  // Centros de costo (template)
  // ---------------------------------------------------------------------------

  filtraCierresCentroCosto(centroCosto: string): number {
    const resumen = this.resumenPorCentro[centroCosto];
    return resumen ? resumen.porcentaje : 0;
  }

  getTextoPorcentajeCentro(centroCosto: string): string {
    const resumen = this.resumenPorCentro[centroCosto];
    return resumen ? resumen.texto : 'Sin cierre registrado';
  }

  // ---------------------------------------------------------------------------
  // Lista de centros (búsqueda / filtro / orden)
  // ---------------------------------------------------------------------------

  /**
   * Centros que se muestran según búsqueda, filtro y orden.
   * Se recalcula solo cuando cambia algo (clave), no en cada ciclo de detección de cambios.
   * El centro seleccionado siempre aparece primero, aunque no calce con el filtro.
   */
  get centrosFiltrados(): CentroCostoItem[] {
    const key = [
      this.normalizarBusqueda(this.filtroCentroTexto),
      this.filtroEstadoCentro,
      this.ordenCentros,
      this.cerrar.join('|'),
      this.centrosCostoItems.length,
      Object.keys(this.resumenPorCentro).length,
      this.versionResumen
    ].join('§');

    if (key === this.centrosFiltradosKey) {
      return this.centrosFiltradosValor;
    }

    const texto = this.normalizarBusqueda(this.filtroCentroTexto);
    let lista = this.centrosCostoItems.filter(centro => {
      if (texto && !this.normalizarBusqueda(centro.nombre).includes(texto)) {
        return false;
      }
      return this.calzaFiltroEstado(centro.nombre, this.filtroEstadoCentro);
    });

    lista = lista.slice().sort((a, b) => {
      if (this.ordenCentros === 'nombre') {
        return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
      }
      const diferencia = this.filtraCierresCentroCosto(a.nombre) - this.filtraCierresCentroCosto(b.nombre);
      return this.ordenCentros === 'porcentaje-asc' ? diferencia : -diferencia;
    });

    // El seleccionado arriba
    const seleccionado = this.cerrar.length ? this.centrosCostoItems.find(c => c.nombre === this.cerrar[0]) : null;
    if (seleccionado) {
      lista = [seleccionado].concat(lista.filter(c => c.nombre !== seleccionado.nombre));
    }

    this.centrosFiltradosKey = key;
    this.centrosFiltradosValor = lista;
    return lista;
  }

  /** Cantidad de centros por filtro (para los contadores de los botones). */
  contarCentros(filtro: 'todos' | 'sin' | 'parcial' | 'completo'): number {
    return this.centrosCostoItems.filter(c => this.calzaFiltroEstado(c.nombre, filtro)).length;
  }

  /** Cambia entre lista y tarjetas y lo recuerda para la próxima vez (en este navegador). */
  cambiarVistaCentros(vista: 'lista' | 'tarjetas') {
    this.vistaCentros = vista;
    try { localStorage.setItem('cierreAnual.vistaCentros', vista); } catch (e) { }
  }

  private leerVistaCentros(): 'lista' | 'tarjetas' {
    try {
      return localStorage.getItem('cierreAnual.vistaCentros') === 'tarjetas' ? 'tarjetas' : 'lista';
    } catch (e) {
      return 'lista';
    }
  }

  /** Paso 2 completo: tipo elegido y fechas listas. */
  periodoListo(): boolean {
    if (this.tipoCierre === 'directo') {
      return !!this.fechaCorte;
    }
    if (this.tipoCierre === 'etapas') {
      return !!this.agno && this.areEtapasConfiguradas();
    }
    return false;
  }

  /** Texto corto del paso 2 para la barra de pasos. */
  getTextoPeriodoCorto(): string {
    if (!this.tipoCierre) {
      return 'Elige directo o por etapas';
    }
    if (this.tipoCierre === 'directo') {
      return this.fechaCorte ? 'Hasta el ' + this.getFechaCorteVisible() : 'Falta la fecha';
    }
    return this.periodoListo()
      ? this.getPeriodoVisible() + ' · ' + this.cantidadEtapas + ' etapas'
      : 'Faltan fechas de etapas';
  }

  limpiarFiltrosCentros() {
    this.filtroCentroTexto = '';
    this.filtroEstadoCentro = 'todos';
  }

  hayFiltrosCentros(): boolean {
    return !!this.filtroCentroTexto || this.filtroEstadoCentro !== 'todos';
  }

  tieneCierre(nombre: string): boolean {
    return !!this.agnoUltimoCierrePorCentro[nombre];
  }

  trackByCentro(index: number, centro: CentroCostoItem) {
    return centro.nombre;
  }

  private calzaFiltroEstado(nombre: string, filtro: string): boolean {
    const porcentaje = this.filtraCierresCentroCosto(nombre);
    switch (filtro) {
      case 'sin': return !this.tieneCierre(nombre);
      case 'parcial': return this.tieneCierre(nombre) && porcentaje < 99.995;
      case 'completo': return porcentaje >= 99.995;
      default: return true;
    }
  }

  private normalizarBusqueda(texto: string): string {
    return (texto || '').toString().toLowerCase().trim()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  activate(centroCosto: CentroCostoItem) {
    this.cerrar = this.cerrar.includes(centroCosto.nombre) ? [] : [centroCosto.nombre];
    // Al elegir un centro, el paso 1 se comprime
    this.editandoCentro = false;
    this.selectCentro.emit(this.cerrar);
  }

  /** El paso 1 muestra la lista completa si no hay centro elegido o si se pidió cambiarlo. */
  mostrarListaCentros(): boolean {
    return !this.cerrar.length || this.editandoCentro;
  }

  /** "Cambiar": vuelve a abrir la lista sin perder el centro elegido. */
  cambiarCentro() {
    this.editandoCentro = true;
  }

  /** "Mantener": cierra la lista dejando el centro que ya estaba elegido. */
  mantenerCentro() {
    this.editandoCentro = false;
  }

  /** % y texto del centro elegido, para la vista comprimida. */
  get centroSeleccionado(): CentroCostoItem {
    return this.cerrar.length ? this.centrosCostoItems.find(c => c.nombre === this.cerrar[0]) || null : null;
  }

  isActive(centroCosto: CentroCostoItem): boolean {
    return this.cerrar.includes(centroCosto.nombre);
  }

  limpiarSeleccion() {
    this.cerrar = [];
    this.editandoCentro = false;
    this.selectCentro.emit(this.cerrar);
  }

  getCentroCardStyle(centro: CentroCostoItem): any {
    return this.getEstilosCentro(centro).card;
  }

  getCentroIconStyle(centro: CentroCostoItem): any {
    return this.getEstilosCentro(centro).icon;
  }

  getCentroTextStyle(centro: CentroCostoItem): any {
    return this.getEstilosCentro(centro).text;
  }

  getCentroMetaStyle(centro: CentroCostoItem): any {
    return this.getEstilosCentro(centro).meta;
  }

  getCentroProgressTrackStyle(centro: CentroCostoItem): any {
    return this.getEstilosCentro(centro).track;
  }

  getCentroProgressStyle(centro: CentroCostoItem): any {
    return this.getEstilosCentro(centro).progress;
  }

  // ---------------------------------------------------------------------------
  // Formulario
  // ---------------------------------------------------------------------------

  limpiar() {
    this.resetFormulario();
    this.selectCentro.emit(this.cerrar);
  }

  setTipoCierre(tipo: string) {
    this.tipoCierre = tipo;
    this.fechaCorte = null;
    this.limpiarInputFechaCorte();

    if (tipo !== 'etapas') {
      this.cantidadEtapas = null;
      this.etapasCierre = [];
      return;
    }

    if (this.cantidadEtapas) {
      this.buildEtapas();
    }
  }

  setCantidadEtapas(cantidad: number) {
    this.cantidadEtapas = cantidad;
    this.buildEtapas();
  }

  onFechaCorteChange(valorFecha: any) {
    this.fechaCorte = valorFecha ? this.ReturnFecha(valorFecha) : null;
    this.syncEtapasDesdeFechaCorte();
  }

  onFechaInicioEtapaChange(index: number, value: string) {
    if (index !== 0 || !this.etapasCierre[index]) {
      return;
    }

    this.fechaCorte = value ? this.ReturnFecha(value) : null;
    this.etapasCierre[index].fechaInicio = value || null;
    this.syncEtapasDesdeFechaCorte();
  }

  onFechaFinEtapaChange(index: number, value: string) {
    if (!this.etapasCierre[index]) {
      return;
    }

    this.etapasCierre[index].fechaFin = value || null;

    for (let etapaIndex = index + 1; etapaIndex < this.etapasCierre.length; etapaIndex++) {
      const etapaAnterior = this.etapasCierre[etapaIndex - 1];
      this.etapasCierre[etapaIndex].fechaInicio = etapaAnterior && etapaAnterior.fechaFin
        ? this.getNextDateInputValue(etapaAnterior.fechaFin)
        : null;
      this.limpiarFinSiEsInvalido(this.etapasCierre[etapaIndex]);
    }
  }

  ReturnFecha(valorFecha: any): string | null {
    const valor = (valorFecha || '').toString();

    if (valor.includes('/')) {
      const [dia, mes, agno] = valor.split('/');
      return agno + '-' + mes + '-' + dia + 'T00:00:00';
    }

    if (valor.includes('-')) {
      return valor + 'T00:00:00';
    }

    return null;
  }

  // ---------------------------------------------------------------------------
  // Textos del template
  // ---------------------------------------------------------------------------

  puedeConcluir(): boolean {
    const etapasValidas = this.tipoCierre !== 'etapas' || this.areEtapasConfiguradas();
    const fechaDirectaValida = this.tipoCierre !== 'directo' || !!this.fechaCorte;
    return !!this.agno
      && this.cerrar.length === 1
      && !!this.tipoCierre
      && fechaDirectaValida
      && etapasValidas
      && !this.loading;
  }

  getTextoAccionPrincipal(): string {
    if (this.loading) {
      return 'Procesando cierre...';
    }

    if (!this.cerrar.length) {
      return 'Elige el centro de costo (paso 1)';
    }

    if (!this.tipoCierre) {
      return 'Elige si el cierre es directo o por etapas (paso 2)';
    }

    if (!this.agno) {
      return 'Selecciona el año base (paso 2)';
    }

    if (this.tipoCierre === 'directo' && !this.fechaCorte) {
      return 'Elige la fecha de corte (paso 2)';
    }

    if (this.tipoCierre === 'etapas' && !this.cantidadEtapas) {
      return 'Indica la cantidad de etapas (paso 2)';
    }

    if (this.tipoCierre === 'etapas' && !this.areEtapasConfiguradas()) {
      return 'Completa las fechas de las etapas (paso 2)';
    }

    return 'Revisar y concluir cierre';
  }

  getResumenSeleccion(): string {
    return this.cerrar.length ? this.cerrar[0] : 'Aun no hay centro seleccionado.';
  }

  getFechaCorteVisible(): string {
    if (!this.fechaCorte) {
      return 'Pendiente';
    }

    const fecha = this.fechaCorte.split('T')[0].split('-');
    return fecha[2] + '/' + fecha[1] + '/' + fecha[0];
  }

  getFechaCorteInputVisible(): string {
    return this.fechaCorte ? this.fechaCorte.split('T')[0] : '';
  }

  getPeriodoVisible(): string {
    const agnoCierre = this.getAgnoCierre();
    if (!agnoCierre) {
      return '--';
    }

    const fechaCorteOperativa = this.getFechaCorteOperativa();
    if (!fechaCorteOperativa) {
      return agnoCierre.toString();
    }

    const agnoFinal = this.getAgnoDeFecha(fechaCorteOperativa) || agnoCierre;
    return agnoFinal > agnoCierre
      ? agnoCierre + ' - ' + agnoFinal
      : agnoCierre.toString();
  }

  /**
   * Año en que se guarda el cierre (un documento por año).
   * - Por etapas: el año base elegido en el formulario.
   * - Directo: el año de la fecha de corte (antes se usaba el año actual, y un cierre al 31/12/2025
   *   hecho en enero de 2026 quedaba guardado como 2026).
   */
  getAgnoCierre(): number {
    if (this.tipoCierre === 'directo') {
      return this.getAgnoDeFecha(this.fechaCorte) || this.agno;
    }
    return this.agno;
  }

  private getAgnoDeFecha(fecha: string): number {
    const soloFecha = this.getDateOnly(fecha);
    return soloFecha ? Number(soloFecha.split('-')[0]) || null : null;
  }

  getTipoCierreVisible(): string {
    if (this.tipoCierre === 'directo') {
      return 'Directo';
    }

    if (this.tipoCierre === 'etapas') {
      return this.cantidadEtapas ? 'Por etapas (' + this.cantidadEtapas + ')' : 'Por etapas';
    }

    return 'Pendiente';
  }

  getResumenEtapas(): string {
    if (this.tipoCierre !== 'etapas') {
      return 'Sin etapas';
    }

    if (!this.cantidadEtapas) {
      return 'Pendiente';
    }

    return this.areEtapasConfiguradas()
      ? this.cantidadEtapas + ' etapas configuradas'
      : this.cantidadEtapas + ' etapas por configurar';
  }

  // ---------------------------------------------------------------------------
  // Cierre
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Vista previa: qué se va a cerrar antes de confirmar
  // ---------------------------------------------------------------------------

  /**
   * Botón principal: trae los pagos del centro desde la Cuenta Corriente (backend Nest, la misma fuente
   * que la pantalla Cuenta Corriente) y abre la vista previa. No cierra nada todavía.
   * - confirmados = pagos pagados  → se cierran
   * - pendientes  = pagos sin pagar → quedan para el próximo cierre (salvo "incluir pendientes")
   */
  revisarCierre() {
    if (!this.puedeConcluir() || !this.getFechaCorteOperativa()) {
      return;
    }

    const centroCosto = this.cerrar[0];
    const filtro: any = {
      inicio: null, termino: null, oc: null, proveedor: '', cCosto: centroCosto,
      factura: null, pago: null, tipoGasto: '', subTipoGasto: '', estado: 0
    };

    this.loading = true;
    forkJoin(
      this.CuentaCorriente.getCuentaCorrienteConfirmadosFilter(filtro).pipe(catchError(() => of(null))),
      this.CuentaCorriente.getCuentaCorrientePendientesfilter(filtro).pipe(catchError(() => of(null)))
    ).subscribe(([confirmados, pendientes]: any[]) => {
      this.loading = false;
      if (confirmados === null && pendientes === null) {
        if (typeof Swal !== 'undefined') {
          Swal.fire('Cierre', 'No fue posible cargar la cuenta corriente del centro de costo. Intenta nuevamente.', 'error');
        }
        return;
      }
      this.verPendientesPreview = false;
      this.previewCierre = this.construirPreview(confirmados || [], pendientes || []);
    }, (error: any) => {
      console.error(error);
      this.loading = false;
      if (typeof Swal !== 'undefined') {
        Swal.fire('Cierre', 'No fue posible cargar la cuenta corriente del centro de costo. Intenta nuevamente.', 'error');
      }
    });
  }

  /** Compatibilidad: el botón antiguo llamaba a concluir(). Ahora siempre pasa por la vista previa. */
  concluir() {
    this.revisarCierre();
  }

  cerrarPreview() {
    this.previewCierre = null;
  }

  /** Cambia si se incluyen los pendientes y recalcula la vista previa con los mismos datos. */
  toggleIncluirPendientes(valor: boolean) {
    this.incluirPendientes = !!valor;
    if (this.previewCierre) {
      this.previewCierre = this.construirPreview(this.previewCierre.confirmados, this.previewCierre.pendientesCC);
    }
  }

  /**
   * Clasifica los pagos de la cuenta corriente del centro:
   * - solo egresos (OC, OP, egresos directos, caja chica); ingresos y contratos no se cierran aquí;
   * - dentro del período: desde getFechaInicioOperativa() hasta la fecha de corte;
   * - que no estén ya en un cierre anterior (por idEstadoPago).
   */
  private construirPreview(confirmados: any[], pendientesCC: any[]): any {
    const centro = this.normalizarBusqueda(this.cerrar[0]);
    const tiposEgreso = this.getTiposEgreso();
    const cerrados = this.getIdsEstadoPagoCerrados();
    const fechaInicio = this.getFechaInicioOperativa();
    const fechaCorte = this.getDateOnly(this.getFechaCorteOperativa());

    const aCerrar: any[] = [];
    const pendientes: any[] = [];
    const diagnostico = {
      confirmados: (confirmados || []).length,
      pendientes: (pendientesCC || []).length,
      otroCentro: 0,
      otroTipo: 0,
      sinFecha: 0,
      antesDelInicio: 0,
      despuesDelCorte: 0,
      yaCerrados: 0
    };
    const movimientos: { [id: string]: boolean } = {};

    const procesar = (filas: any[], pagado: boolean) => {
      (filas || []).forEach((m: any) => {
        if (!m) {
          return;
        }
        if (m.nombreCentroCosto && this.normalizarBusqueda(m.nombreCentroCosto) !== centro) {
          diagnostico.otroCentro++;
          return;
        }
        if (tiposEgreso.length && tiposEgreso.indexOf(Number(m.tipoOC)) < 0) {
          diagnostico.otroTipo++;
          return;
        }
        const fecha = this.getDateOnly(m.fechaPago);
        if (!fecha) {
          diagnostico.sinFecha++;
          return;
        }
        if (fechaCorte && fecha > fechaCorte) {
          diagnostico.despuesDelCorte++;
          return;
        }
        if (fechaInicio && fecha < fechaInicio) {
          diagnostico.antesDelInicio++;
          return;
        }
        if (m.idEstadoPago && cerrados[String(m.idEstadoPago)]) {
          diagnostico.yaCerrados++;
          return;
        }

        const tipo = this.getTipoMovimientoTexto(m.tipoOC);
        const fila = {
          mov: m,
          pagado,
          tipo,
          folio: m.folio || m.correlativo || '—',
          proveedor: m.nombreProveedor || '',
          descripcion: m.descripcion || '',
          fecha,
          monto: Math.abs(Number(m.monto) || 0),
          factura: m.numeroFactura || '',
          numeroPago: m.numeroPago || '',
          estado: pagado ? 4 : 2,
          estadoTexto: pagado ? 'Pagado' : 'Pendiente'
        };

        if (pagado || this.incluirPendientes) {
          aCerrar.push(fila);
          movimientos[String(m.idMovimiento)] = true;
        } else {
          pendientes.push(fila);
        }
      });
    };

    procesar(confirmados, true);
    procesar(pendientesCC, false);

    const porFecha = (a: any, b: any) => (a.fecha || '').localeCompare(b.fecha || '');
    aCerrar.sort(porFecha);
    pendientes.sort(porFecha);
    const sumar = (filas: any[]) => Math.ceil(filas.reduce((acc, f) => acc + f.monto, 0));

    return {
      confirmados,
      pendientesCC,
      aCerrar,
      pendientes,
      anulados: 0,
      yaCerrados: diagnostico.yaCerrados,
      fechaInicio,
      ordenesACerrar: Object.keys(movimientos).length,
      totalACerrar: sumar(aCerrar),
      totalPendiente: sumar(pendientes),
      sinFactura: aCerrar.filter(f => !f.factura).length,
      diagnostico
    };
  }

  /**
   * Desde cuándo cuenta el cierre:
   * - por etapas: inicio de la etapa 1;
   * - directo: el día siguiente al último cierre de este centro (si nunca se cerró, desde el principio).
   *   Así no se vuelven a tomar pagos de períodos cerrados con el sistema antiguo.
   */
  getFechaInicioOperativa(): string | null {
    if (this.tipoCierre === 'etapas') {
      const primeraEtapa = this.etapasCierre.length ? this.etapasCierre[0] : null;
      return this.getDateOnly(primeraEtapa && primeraEtapa.fechaInicio);
    }

    const centro = this.cerrar.length ? this.cerrar[0] : null;
    const ultimo = centro ? this.getUltimoCierrePorCentro(centro) : null;
    if (!ultimo) {
      return null;
    }
    const timestamp = this.getFechaCorteHistorica(ultimo, centro);
    if (!timestamp) {
      return null;
    }
    const siguiente = new Date(timestamp);
    siguiente.setDate(siguiente.getDate() + 1);
    return this.formatDateInput(siguiente);
  }

  /** Término de la última etapa (YYYY-MM-DD), para mostrarlo en la vista previa. */
  getFechaCorteInputEtapas(): string {
    return this.getDateOnly(this.getFechaCorteOperativa()) || '';
  }

  /** Texto para el paso 2 (directo): desde cuándo entra. */
  getTextoInicioDirecto(): string {
    const inicio = this.getFechaInicioOperativa();
    return inicio
      ? 'desde el ' + this.formatFechaPreview(inicio) + ' (día siguiente al último cierre de este centro)'
      : 'desde el primer pago registrado (este centro no tiene cierres anteriores)';
  }

  /** Tipos de movimiento que son egresos (salen de environment.tiposOC, igual que la Cuenta Corriente). */
  private getTiposEgreso(): number[] {
    const tipos: any = (environment as any).tiposOC || {};
    return [tipos.ordenCompra, tipos.ordenPedido, tipos.egreso, tipos.cajaChica]
      .filter(v => v !== undefined && v !== null)
      .map(v => Number(v));
  }

  private getTipoMovimientoTexto(tipoOC: any): string {
    const tipos: any = (environment as any).tiposOC || {};
    const t = Number(tipoOC);
    if (t === Number(tipos.ordenCompra)) { return 'OC'; }
    if (t === Number(tipos.ordenPedido)) { return 'OP'; }
    if (t === Number(tipos.cajaChica)) { return 'Caja chica'; }
    if (t === Number(tipos.egreso)) { return 'Egreso'; }
    return 'Mov.';
  }

  /** idEstadoPago que ya están en algún cierre del histórico. */
  private getIdsEstadoPagoCerrados(): { [id: string]: boolean } {
    const ids: { [id: string]: boolean } = {};
    (this.cierresHistoricos || []).forEach(cierre => {
      (cierre.OC || []).concat(cierre.OP || []).forEach((orden: any) => {
        (orden.estadosPagos || []).forEach((pago: any) => {
          if (pago && pago.idEstadoPago) {
            ids[String(pago.idEstadoPago)] = true;
          }
        });
      });
    });
    return ids;
  }

  // ---------------------------------------------------------------------------
  // Confirmar
  // ---------------------------------------------------------------------------

  /**
   * Guarda el cierre en el histórico (Firebase, documento del año).
   * Cada movimiento de la cuenta corriente se guarda como una "orden" con sus pagos cerrados
   * (idEstadoPago incluido), así lo leen igual el % de los centros y el panel de historial.
   * Los pagos no se modifican en el backend: "cerrado" = está en un cierre del histórico.
   */
  confirmarCierre() {
    const preview = this.previewCierre;
    if (!preview || !preview.aCerrar.length || !this.puedeConcluir() || !this.getFechaCorteOperativa()) {
      return;
    }

    const centro = this.cerrar[0];
    const ordenes: { [id: string]: any } = {};
    preview.aCerrar.forEach((fila: any) => {
      const m = fila.mov;
      const id = 'nest-' + m.idMovimiento;
      if (!ordenes[id]) {
        ordenes[id] = {
          _id: id,
          origen: 'nest',
          idMovimiento: m.idMovimiento,
          folio: m.folio || m.correlativo || null,
          tipoOC: m.tipoOC,
          tipo: fila.tipo,
          subCentroCosto: centro,
          ingresoEgreso: 1,
          proveedor: m.nombreProveedor ? { nombre: m.nombreProveedor } : null,
          descripcion: m.descripcion || null,
          estadosPagos: []
        };
      }
      ordenes[id].estadosPagos.push({
        idEstadoPago: m.idEstadoPago,
        fecha: fila.fecha + 'T00:00:00',
        monto: fila.monto,
        factura: m.numeroFactura || null,
        numeroPago: m.numeroPago || null,
        estado: m.estado,
        pagado: fila.pagado,
        cerrado: true
      });
    });

    const lista = Object.keys(ordenes).map(k => ordenes[k]);
    const cierre: any = {
      _id: null,
      agno: this.getAgnoCierre(),
      OC: lista.filter(o => o.tipo !== 'OP'),
      OP: lista.filter(o => o.tipo === 'OP'),
      detalleCierre: [this.buildDetalleCierre(preview)]
    };

    this.loading = true;
    this.persistirCierre(cierre).subscribe(() => {
      this.loading = false;
      this.previewCierre = null;
      this.showConcluirSuccess(preview);
      this.reload.emit(null);
    }, (error: any) => this.handleConcluirError(error));
  }

  retEP(estadoPagos: any[]): any[] {
    return (estadoPagos || []).filter(estadoPago => this.debeCerrarse(estadoPago));
  }

  /**
   * Un pago se cierra si: está en el período, no se había cerrado antes, no está anulado
   * y está PAGADO (estado 4). Si "incluir pendientes" está marcado, también entran los no pagados.
   */
  debeCerrarse(estadoPago: any): boolean {
    if (!estadoPago || estadoPago.cerrado || !this.isEstadoPagoEnPeriodo(estadoPago) || this.esAnulado(estadoPago)) {
      return false;
    }
    return this.incluirPendientes || this.esPagado(estadoPago);
  }

  private esPagado(estadoPago: any): boolean {
    return Number(estadoPago && estadoPago.estado) === 4;
  }

  private esAnulado(estadoPago: any): boolean {
    return Number(estadoPago && estadoPago.estado) === 5;
  }

  getEstadoPagoTexto(estadoPago: any): string {
    switch (Number(estadoPago && estadoPago.estado)) {
      case 1: return 'Orden de compra';
      case 2: return 'Comprometido';
      case 3: return 'Facturado';
      case 4: return 'Pagado';
      case 5: return 'Anulado';
      default: return 'Sin estado';
    }
  }

  /** dd/mm/aaaa para la vista previa. */
  formatFechaPreview(fecha: string): string {
    if (!fecha) {
      return '--';
    }
    const partes = fecha.split('-');
    return partes.length === 3 ? partes[2] + '/' + partes[1] + '/' + partes[0] : fecha;
  }

  cerrarEP(ordenesOriginales: any[], ordenesCierre: any[], tipo: number): Observable<any>[] {
    const idsSeleccionados: { [key: string]: boolean } = {};
    (ordenesCierre || []).forEach(orden => idsSeleccionados[String(orden._id)] = true);

    return (ordenesOriginales || [])
      .filter(orden => !!idsSeleccionados[String(orden._id)])
      .map(orden => {
        orden.estadosPagos = (orden.estadosPagos || []).map(estadoPago =>
          this.debeCerrarse(estadoPago)
            ? { ...estadoPago, cerrado: true }
            : { ...estadoPago }
        );

        const put$: Observable<any> = tipo == 1
          ? this.OrdenCompra.putOrdenCompra(orden)
          : this.OrdenPedido.putOrdenPedido(orden);

        return put$.pipe(
          map(() => ({ ok: true, folio: orden.folio || orden._id, tipo })),
          catchError((error: any) => {
            console.error('No se pudo marcar como cerrada la orden', orden.folio || orden._id, error);
            return of({ ok: false, folio: orden.folio || orden._id, tipo });
          })
        );
      });
  }

  onlyUnique(value: any, index: number, self: any[]): boolean {
    return self.findIndex(el => el._id === value._id) === index;
  }

  private filtrarOrdenesEnPeriodo(ordenes: any[]): any[] {
    return (ordenes || [])
      .map(orden => ({ ...orden, estadosPagos: this.retEP(orden.estadosPagos || []) }))
      .filter(orden => orden.estadosPagos.length);
  }

  private persistirCierre(cierre: any): Observable<any> {
    return this.Cierre.getCierreByAgno(cierre.agno).pipe(
      take(1),
      mergeMap((cierreHistorico: any[]) => {
        if (!cierreHistorico || !cierreHistorico.length) {
          return this.Cierre.guardarCierreEnFirebase(cierre);
        }

        const historico = cierreHistorico[0];
        historico.OC = this.mergeOrdenesCierre(historico.OC, cierre.OC);
        historico.OP = this.mergeOrdenesCierre(historico.OP, cierre.OP);
        historico.detalleCierre = this.mergeDetalleCierre(historico.detalleCierre, cierre.detalleCierre);

        return this.Cierre.guardarCierreEnFirebase(historico);
      }),
      take(1)
    );
  }

  private handleConcluirError(error: any) {
    console.log(error);
    this.loading = false;
    if (typeof Swal !== 'undefined') {
      Swal.fire('Cierre', 'No fue posible completar el cierre. Intenta nuevamente.', 'error');
    }
  }

  /** El cierre quedó guardado, pero algunas órdenes no se pudieron marcar como cerradas. */
  private showMarcadoParcial(fallidas: any[]) {
    if (typeof Swal === 'undefined') {
      return;
    }

    const folios = fallidas.map(f => (f.tipo == 1 ? 'OC ' : 'OP ') + f.folio).join(', ');
    Swal.fire({
      title: 'Cierre guardado con avisos',
      html: '<p style="font-size:14px">El cierre de <b>' + (this.cerrar[0] || 'el centro') + '</b> quedó registrado, '
        + 'pero estas órdenes no se pudieron marcar como cerradas:</p>'
        + '<p style="font-size:13px"><b>' + folios + '</b></p>'
        + '<p style="font-size:13px;color:#888">Repite el cierre con los mismos datos para marcarlas: '
        + 'el histórico no duplica los pagos que ya están registrados.</p>',
      icon: 'warning'
    });
  }

  private showConcluirSuccess(preview?: any) {
    if (typeof Swal === 'undefined') {
      return;
    }

    const centro = this.cerrar.length ? this.cerrar[0] : 'centro seleccionado';
    const pendientes = preview && preview.pendientes.length && !this.incluirPendientes
      ? '<p style="font-size:13px;color:#888">Quedaron ' + preview.pendientes.length + ' pago(s) pendientes ($ '
        + this.formatMonto(preview.totalPendiente) + ') para el próximo cierre.</p>'
      : '';
    Swal.fire({
      title: 'Cierre realizado',
      html: '<p style="font-size:14px">Se cerró <b>' + centro + '</b> para el período <b>' + this.getPeriodoVisible() + '</b>.</p>'
        + (preview ? '<p style="font-size:14px">' + preview.aCerrar.length + ' pago(s) por $ ' + this.formatMonto(preview.totalACerrar) + '.</p>' : '')
        + pendientes,
      icon: 'success'
    });
  }

  formatMonto(valor: number): string {
    return Math.round(Number(valor) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  private buildDetalleCierre(preview?: any): any {
    const esEtapas = this.tipoCierre === 'etapas';

    return {
      // Foto de los números al momento de cerrar
      resumen: preview ? {
        pagosCerrados: preview.aCerrar.length,
        totalCerrado: preview.totalACerrar,
        ordenesCerradas: preview.ordenesACerrar,
        pendientesExcluidos: this.incluirPendientes ? 0 : preview.pendientes.length,
        totalPendiente: this.incluirPendientes ? 0 : preview.totalPendiente,
        incluyePendientes: this.incluirPendientes
      } : null,
      fechaRegistro: new Date().toISOString(),
      idUsuario: this.getIdUsuarioActual(),
      centroCosto: this.cerrar[0],
      tipoCierre: this.tipoCierre,
      cantidadEtapas: esEtapas ? this.cantidadEtapas : 1,
      fechaInicio: esEtapas && this.etapasCierre.length ? this.etapasCierre[0].fechaInicio : (preview ? preview.fechaInicio : null),
      origen: 'nest',
      fechaCorte: this.getFechaCorteOperativa(),
      etapas: esEtapas
        ? this.etapasCierre.map(etapa => ({
            numero: etapa.numero,
            fechaInicio: etapa.fechaInicio,
            fechaFin: etapa.fechaFin
          }))
        : []
    };
  }

  /**
   * Un detalle por centro dentro del documento del año (el más reciente, que es el que leen las pantallas).
   * Si el centro ya tenía uno, el anterior no se pierde: queda en `historial` del nuevo.
   */
  private mergeDetalleCierre(actual: any[], nuevo: any[]): any[] {
    const nuevoDetalle = nuevo[0];
    const anterior = (actual || []).find(detalle => detalle && detalle.centroCosto === nuevoDetalle.centroCosto);
    const otros = (actual || []).filter(detalle => detalle && detalle.centroCosto !== nuevoDetalle.centroCosto);

    if (anterior) {
      const { historial, ...detalleAnterior } = anterior;
      nuevoDetalle.historial = (historial || []).concat([detalleAnterior]);
    }

    return otros.concat([nuevoDetalle]);
  }

  /**
   * Junta las órdenes del histórico con las del cierre nuevo.
   * Si una orden ya estaba (mismo _id), se le AGREGAN los pagos nuevos en vez de descartarla
   * (antes se quedaba la copia vieja y los pagos nuevos no llegaban al histórico).
   * Un pago que ya estaba no se repite (misma llave: orden + fecha + monto + n° pago + factura).
   */
  private mergeOrdenesCierre(historicas: any[], nuevas: any[]): any[] {
    const porId: { [id: string]: any } = {};
    const resultado = (historicas || []).map(orden => {
      const copia = { ...orden, estadosPagos: (orden.estadosPagos || []).slice() };
      if (orden && orden._id !== undefined && orden._id !== null) {
        porId[String(orden._id)] = copia;
      }
      return copia;
    });

    (nuevas || []).forEach(orden => {
      const existente = orden && orden._id !== undefined && orden._id !== null ? porId[String(orden._id)] : null;
      if (!existente) {
        resultado.push(orden);
        if (orden && orden._id !== undefined && orden._id !== null) {
          porId[String(orden._id)] = orden;
        }
        return;
      }

      const llaves: { [llave: string]: boolean } = {};
      existente.estadosPagos.forEach(pago => llaves[this.buildPagoCerradoKey(existente, pago)] = true);
      (orden.estadosPagos || []).forEach(pago => {
        const llave = this.buildPagoCerradoKey(existente, pago);
        if (!llaves[llave]) {
          llaves[llave] = true;
          existente.estadosPagos.push(pago);
        }
      });
    });

    return resultado;
  }

  // ---------------------------------------------------------------------------
  // Fechas y etapas
  // ---------------------------------------------------------------------------

  private isEstadoPagoEnPeriodo(estadoPago: any): boolean {
    const fechaPago = this.getDateOnly(estadoPago && estadoPago.fecha);
    const fechaFin = this.getDateOnly(this.getFechaCorteOperativa());
    if (!fechaPago || !fechaFin || fechaPago > fechaFin) {
      return false;
    }

    if (this.tipoCierre !== 'etapas') {
      return true;
    }

    const primeraEtapa = this.etapasCierre.length ? this.etapasCierre[0] : null;
    const fechaInicio = this.getDateOnly(primeraEtapa && primeraEtapa.fechaInicio);
    return !!fechaInicio && fechaPago >= fechaInicio;
  }

  private getDateOnly(value: any): string | null {
    if (!value) {
      return null;
    }

    if (value instanceof Date) {
      return isNaN(value.getTime()) ? null : value.toISOString().split('T')[0];
    }

    const date = String(value).split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return date;
    }

    const parts = date.split('/');
    if (parts.length === 3) {
      return parts[2] + '-' + parts[1].padStart(2, '0') + '-' + parts[0].padStart(2, '0');
    }

    return null;
  }

  private getFechaCorteOperativa(): string | null {
    if (this.tipoCierre === 'etapas') {
      const ultimaEtapa = this.etapasCierre.length ? this.etapasCierre[this.etapasCierre.length - 1] : null;
      return ultimaEtapa && ultimaEtapa.fechaFin ? this.ReturnFecha(ultimaEtapa.fechaFin) : null;
    }

    return this.fechaCorte;
  }

  private getFechaCorteInputValue(): string | null {
    return this.fechaCorte ? this.fechaCorte.split('T')[0] : null;
  }

  private buildEtapas() {
    if (!this.cantidadEtapas || this.cantidadEtapas < 2) {
      this.etapasCierre = [];
      return;
    }

    const etapasPrevias = this.etapasCierre || [];
    const fechaBase = this.getFechaCorteInputValue();
    const nuevasEtapas = [];

    for (let index = 0; index < this.cantidadEtapas; index++) {
      const etapaActual = etapasPrevias[index] || {};
      const anterior = index > 0 ? (nuevasEtapas[index - 1] || etapasPrevias[index - 1]) : null;

      nuevasEtapas.push({
        numero: index + 1,
        fechaInicio: index === 0
          ? (etapaActual.fechaInicio || fechaBase)
          : this.getNextDateInputValue(anterior && anterior.fechaFin ? anterior.fechaFin : null),
        fechaFin: etapaActual.fechaFin || null
      });
    }

    this.etapasCierre = nuevasEtapas;
    this.syncEtapasDesdeFechaCorte();
  }

  private syncEtapasDesdeFechaCorte() {
    if (!this.etapasCierre.length) {
      return;
    }

    this.etapasCierre[0].fechaInicio = this.getFechaCorteInputValue();
    this.limpiarFinSiEsInvalido(this.etapasCierre[0]);

    for (let index = 1; index < this.etapasCierre.length; index++) {
      this.etapasCierre[index].fechaInicio = this.getNextDateInputValue(this.etapasCierre[index - 1].fechaFin || null);
      this.limpiarFinSiEsInvalido(this.etapasCierre[index]);
    }
  }

  private limpiarFinSiEsInvalido(etapa: any) {
    if (etapa.fechaFin && etapa.fechaInicio && etapa.fechaFin < etapa.fechaInicio) {
      etapa.fechaFin = null;
    }
  }

  private areEtapasConfiguradas(): boolean {
    return !!this.cantidadEtapas
      && this.etapasCierre.length === this.cantidadEtapas
      && this.etapasCierre.every(etapa => !!etapa.fechaInicio && !!etapa.fechaFin && etapa.fechaFin >= etapa.fechaInicio);
  }

  private getNextDateInputValue(value: string): string | null {
    if (!value) {
      return null;
    }

    const fecha = new Date(value + 'T00:00:00');
    fecha.setDate(fecha.getDate() + 1);
    return this.formatDateInput(fecha);
  }

  private formatDateInput(fecha: Date): string {
    const month = (fecha.getMonth() + 1).toString().padStart(2, '0');
    const day = fecha.getDate().toString().padStart(2, '0');
    return fecha.getFullYear() + '-' + month + '-' + day;
  }

  private getIdUsuarioActual(): any {
    try {
      const usuario = JSON.parse(localStorage.getItem('usuario') || 'null');
      return usuario && usuario.idUsuario ? usuario.idUsuario : null;
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Estado inicial
  // ---------------------------------------------------------------------------

  private resetFormulario() {
    this.setAgnoDefault();
    this.cerrar = [];
    this.editandoCentro = false;
    this.tipoCierre = null;
    this.cantidadEtapas = null;
    this.etapasCierre = [];
    this.loading = false;
    this.fechaCorte = null;
    this.incluirPendientes = false;
    this.previewCierre = null;
    this.limpiarInputFechaCorte();
  }

  private limpiarInputFechaCorte() {
    if (typeof $ !== 'undefined') {
      $('#txtfechaCorte').val('');
    }
  }

  private setAgnoDefault() {
    if (!this.agno) {
      this.agno = new Date().getFullYear();
    }
  }

  private buildAgnosDisponibles(): number[] {
    const agnos: number[] = [];
    for (let agno = new Date().getFullYear() + 1; agno >= 2018; agno--) {
      agnos.push(agno);
    }
    return agnos;
  }

  private buildCentrosCostoItems(): CentroCostoItem[] {
    return (this.totales || [])
      .filter(item => !!item && !!item.nombre && !!item.nombre.trim())
      .map(item => ({
        nombre: item.nombre,
        fondo: item.fondo || '#dfe8ef',
        letras: item.letras || '#264052'
      }));
  }

  // ---------------------------------------------------------------------------
  // Historico: porcentajes y ultimo cierre por centro
  // ---------------------------------------------------------------------------

  private rebuildResumenCentros() {
    const resumen: { [key: string]: ResumenCentro } = {};
    const agnos: { [key: string]: number } = {};

    this.centrosCostoItems.forEach(centro => {
      const nombre = centro.nombre;
      const ultimoCierre = this.getUltimoCierrePorCentro(nombre);
      const detalle = this.getDetalleCierreHistorico(ultimoCierre, nombre);

      resumen[nombre] = {
        porcentaje: this.calcularPorcentajeCentro(nombre),
        texto: ultimoCierre
          ? 'Ultimo cierre registrado: ' + this.getPeriodoHistorico(ultimoCierre, detalle)
          : 'Sin cierre registrado'
      };

      if (ultimoCierre) {
        agnos[nombre] = detalle && detalle.fechaCorte
          ? new Date(detalle.fechaCorte).getFullYear()
          : ultimoCierre.agno;
      }
    });

    this.resumenPorCentro = resumen;
    this.agnoUltimoCierrePorCentro = agnos;
    this.versionResumen++;
  }

  private calcularPorcentajeCentro(centroCosto: string): number {
    if (!this.totales) {
      return 0;
    }

    const totalInfo = this.totales.find(el => el.nombre == centroCosto);
    const totalCentro = totalInfo ? totalInfo.totalCentro : 0;
    if (!totalCentro) {
      return 0;
    }

    return Math.min(100, this.getTotalCerradoCentro(centroCosto) * 100 / totalCentro);
  }

  private getTotalCerradoCentro(centroCosto: string): number {
    const pagosRegistrados: { [key: string]: boolean } = {};
    let total = 0;

    this.cierresHistoricos.forEach(cierre => {
      this.getOrdenesEgresoCentro(cierre, centroCosto).forEach(orden => {
        (orden.estadosPagos || []).forEach(estadoPago => {
          const llave = this.buildPagoCerradoKey(orden, estadoPago);
          if (!pagosRegistrados[llave]) {
            pagosRegistrados[llave] = true;
            total += estadoPago.monto || 0;
          }
        });
      });
    });

    return Math.ceil(total);
  }

  private getUltimoCierrePorCentro(centroCosto: string): any {
    let ultimo = null;
    let fechaUltimo = -Infinity;

    this.cierresHistoricos.forEach(cierre => {
      if (!this.getOrdenesEgresoCentro(cierre, centroCosto).length) {
        return;
      }

      const fecha = this.getFechaCorteHistorica(cierre, centroCosto);
      if (!ultimo || fecha >= fechaUltimo) {
        ultimo = cierre;
        fechaUltimo = fecha;
      }
    });

    return ultimo;
  }

  private getOrdenesEgresoCentro(cierre: any, centroCosto: string): any[] {
    if (!cierre) {
      return [];
    }

    return (cierre.OC || [])
      .concat(cierre.OP || [])
      .filter((orden: any) => orden.ingresoEgreso == 1 && orden.subCentroCosto == centroCosto);
  }

  private getFechaCorteHistorica(cierre: any, centroCosto: string): number {
    if (!cierre) {
      return 0;
    }

    const detalle = this.getDetalleCierreHistorico(cierre, centroCosto);
    if (detalle && detalle.fechaCorte) {
      return new Date(detalle.fechaCorte).getTime();
    }

    return cierre.agno ? new Date(cierre.agno, 11, 31).getTime() : 0;
  }

  private getDetalleCierreHistorico(cierre: any, centroCosto: string): any {
    if (!cierre || !cierre.detalleCierre) {
      return null;
    }

    return cierre.detalleCierre.find((item: any) => item && item.centroCosto === centroCosto) || null;
  }

  private getPeriodoHistorico(cierre: any, detalle: any): string {
    if (!cierre) {
      return 'sin periodo';
    }

    if (!detalle || !detalle.fechaCorte) {
      return cierre.agno ? cierre.agno.toString() : 'sin periodo';
    }

    const agnoFinal = new Date(detalle.fechaCorte).getFullYear();
    if (cierre.agno && agnoFinal > cierre.agno) {
      return cierre.agno + ' - ' + agnoFinal;
    }

    return cierre.agno ? cierre.agno.toString() : agnoFinal.toString();
  }

  private buildPagoCerradoKey(orden: any, estadoPago: any): string {
    if (estadoPago && estadoPago.idEstadoPago) {
      return 'ep|' + estadoPago.idEstadoPago;
    }
    return [
      orden && orden._id ? orden._id : '',
      estadoPago && estadoPago.fecha ? estadoPago.fecha : '',
      estadoPago && estadoPago.monto ? estadoPago.monto : 0,
      estadoPago && estadoPago.numeroPago ? estadoPago.numeroPago : '',
      estadoPago && estadoPago.factura ? estadoPago.factura : ''
    ].join('|');
  }

  // ---------------------------------------------------------------------------
  // Colores de las tarjetas
  // ---------------------------------------------------------------------------

  private getEstilosCentro(centro: CentroCostoItem): EstilosCentro {
    const active = this.isActive(centro);
    const key = centro.nombre + '|' + centro.fondo + '|' + centro.letras + '|' + (active ? 1 : 0);

    if (!this.estilosCache[key]) {
      const palette = this.buildCentroPalette(centro, active);
      this.estilosCache[key] = {
        card: { 'background-color': palette.background, 'border-color': palette.border, 'color': palette.text },
        icon: { 'background-color': palette.iconBackground, 'color': palette.iconText },
        text: { 'color': palette.text },
        meta: { 'color': palette.mutedText },
        track: { 'background-color': palette.progressTrack },
        progress: { 'background-color': palette.progressFill }
      };
    }

    return this.estilosCache[key];
  }

  private buildCentroPalette(centro: CentroCostoItem, active: boolean) {
    const fondo = this.normalizeColor(centro && centro.fondo, '#dfe8ef');
    const letras = this.normalizeColor(centro && centro.letras, '#264052');
    const background = this.mixColors(fondo, '#ffffff', active ? 0.78 : 0.88);
    const iconBackground = this.mixColors(fondo, '#ffffff', active ? 0.6 : 0.74);
    const text = this.ensureReadableText(background, letras);

    return {
      background,
      border: this.mixColors(fondo, '#cfd9e1', active ? 0.44 : 0.6),
      text,
      mutedText: this.mixColors(text, '#6c7f8b', active ? 0.2 : 0.42),
      iconBackground,
      iconText: this.ensureReadableText(iconBackground, letras),
      progressTrack: this.mixColors(fondo, '#eef3f7', active ? 0.5 : 0.68),
      progressFill: this.mixColors(fondo, '#8aa1b3', active ? 0.22 : 0.34)
    };
  }

  private ensureReadableText(background: string, preferred: string): string {
    if (this.getContrastRatio(background, preferred) >= 4.2) {
      return preferred;
    }

    return this.getLuminance(background) > 0.62 ? '#244052' : '#ffffff';
  }

  private getContrastRatio(colorA: string, colorB: string): number {
    const luminanceA = this.getLuminance(colorA);
    const luminanceB = this.getLuminance(colorB);
    return (Math.max(luminanceA, luminanceB) + 0.05) / (Math.min(luminanceA, luminanceB) + 0.05);
  }

  private getLuminance(color: string): number {
    const rgb = this.hexToRgb(color);
    const [r, g, b] = [rgb.r, rgb.g, rgb.b].map(channel => {
      const normalized = channel / 255;
      return normalized <= 0.03928
        ? normalized / 12.92
        : Math.pow((normalized + 0.055) / 1.055, 2.4);
    });

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  private mixColors(primary: string, secondary: string, secondaryWeight: number): string {
    const weight = Math.max(0, Math.min(1, secondaryWeight));
    const a = this.hexToRgb(primary);
    const b = this.hexToRgb(secondary);

    return this.rgbToHex(
      Math.round(a.r * (1 - weight) + b.r * weight),
      Math.round(a.g * (1 - weight) + b.g * weight),
      Math.round(a.b * (1 - weight) + b.b * weight)
    );
  }

  private normalizeColor(color: string, fallback: string): string {
    if (!color || typeof color !== 'string') {
      return fallback;
    }

    const trimmed = color.trim();

    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)) {
      return trimmed.length === 4
        ? '#' + trimmed.slice(1).split('').map(char => char + char).join('')
        : trimmed;
    }

    const rgbMatch = trimmed.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (rgbMatch) {
      return this.rgbToHex(+rgbMatch[1], +rgbMatch[2], +rgbMatch[3]);
    }

    return fallback;
  }

  private hexToRgb(hex: string) {
    const normalized = this.normalizeColor(hex, '#ffffff').replace('#', '');
    return {
      r: parseInt(normalized.slice(0, 2), 16),
      g: parseInt(normalized.slice(2, 4), 16),
      b: parseInt(normalized.slice(4, 6), 16)
    };
  }

  private rgbToHex(r: number, g: number, b: number): string {
    return '#' + [r, g, b]
      .map(value => Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0'))
      .join('');
  }

}
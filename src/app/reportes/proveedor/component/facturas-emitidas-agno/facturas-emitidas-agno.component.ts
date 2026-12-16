import { Component, Input, OnChanges, OnInit, SimpleChanges } from '@angular/core';
import { ReporteVentas, ReporteVentasMonth } from '../../../../models/nestReportVentas';

declare var $: any;


interface tablaResumenAgno {
  mes: string,
  registrosClientes: registroClientes[]
}

interface mCentroCosto {
  nombre: string,
  colorLetra: string,
  colorFondo: string
}

interface registroClientes {
  facturas: number,
  tipo: string,
  cliente: string,
  areaNegocio: string,
  centroCosto: mCentroCosto,
  glosa: string,
  fechaEmision: string,
  montoBruto: number,
  estado: string
}

@Component({
  selector: 'app-facturas-emitidas-agno',
  templateUrl: './facturas-emitidas-agno.component.html',
  styleUrls: ['./facturas-emitidas-agno.component.css']
})
export class FacturasEmitidasAgnoComponent implements OnInit, OnChanges {

  @Input() ResumenAgno: ReporteVentasMonth[];
  @Input() proyectadas: ReporteVentasMonth[];
  @Input() centroCosto: string;
  @Input() agno: number;

  constructor() {
  }

  ngOnInit() {
  }

  ngOnChanges(change: SimpleChanges) {
  }

  filtrar(centroCosto: string, arr: registroClientes[], mes?: string): registroClientes[] {
    if (centroCosto)
      return arr.filter(el => el.centroCosto.nombre.toUpperCase() == centroCosto.toUpperCase());
    else
      return arr
  }

  // ---------- Clasificación ----------

  /** Tiene número de factura asignado */
  tieneFactura(el: ReporteVentas): boolean {
    const num: any = (el as any).numeroFactura;
    return num !== null && num !== undefined && String(num).trim() !== '' && String(num).trim() !== '0';
  }

  esPagada(el: ReporteVentas): boolean {
    return el.estado == 4;
  }

  /** Estados válidos para el reporte (igual que antes: 1..3 pendientes, 4 pagado) */
  private esVigente(el: ReporteVentas): boolean {
    return el.estado < 4;
  }

  /** Va en su mes: ya está pagada, o tiene factura y sigue vigente */
  esDelMes(el: ReporteVentas): boolean {
    return this.esPagada(el) || (this.tieneFactura(el) && this.esVigente(el));
  }

  /** Proyectada: sin factura y vigente (sin pagar) */
  esProyectada(el: ReporteVentas): boolean {
    return !this.tieneFactura(el) && this.esVigente(el);
  }

  /** Texto del estado para las filas del mes */
  textoEstado(el: ReporteVentas): string {
    return this.esPagada(el) ? 'Pagado' : 'Facturado';
  }

  /** Facturas que se muestran dentro del mes */
  facturadas(reporteVentas: ReporteVentas[]): ReporteVentas[] {
    if (!reporteVentas)
      return [];
    return reporteVentas.filter(el => this.esDelMes(el));
  }

  /** Proyectadas: sin número de factura y sin pagar */
  pendientes(resumen: ReporteVentasMonth[]): ReporteVentas[] {
    if (!resumen)
      return [];
    return resumen
      .reduce((acc, el) => acc.concat([...(el.reporteVentas || [])]), [])
      .filter(el => this.esProyectada(el));
  }

  // Se mantiene por compatibilidad
  pagadas(reporteVentas: ReporteVentas[]): ReporteVentas[] {
    return this.facturadas(reporteVentas);
  }

  // ---------- Cálculos ----------

  private neto(el: ReporteVentas): number {
    return el.tipo == 5 ? el.monto / 1.19 : el.monto;
  }

  private iva(el: ReporteVentas): number {
    return el.tipo == 5 ? el.monto / 1.19 * .19 : 0;
  }

  private sumar(arr: ReporteVentas[], fn: (el: ReporteVentas) => number): number {
    return (arr || []).reduce((acc, el) => acc + fn(el), 0);
  }

  private todasFacturadas(): ReporteVentas[] {
    if (!this.ResumenAgno)
      return [];
    return this.ResumenAgno.reduce((acc, el) => acc.concat(this.facturadas(el.reporteVentas)), []);
  }

  // Totales por mes
  retTotalNeto(repoVentas: ReporteVentas[]): number {
    return this.sumar(this.facturadas(repoVentas), el => this.neto(el));
  }

  retTotalIVA(repoVentas: ReporteVentas[]): number {
    return this.sumar(this.facturadas(repoVentas), el => this.iva(el));
  }

  retTotalBruto(repoVentas: ReporteVentas[]): number {
    return this.sumar(this.facturadas(repoVentas), el => el.monto);
  }

  // Totales proyectadas
  retTotalNetoProyectadas(): number {
    return this.sumar(this.pendientes(this.ResumenAgno), el => this.neto(el));
  }

  retTotalIVAProyectadas(): number {
    return this.sumar(this.pendientes(this.ResumenAgno), el => this.iva(el));
  }

  retTotalBrutoPendientes(): number {
    return this.sumar(this.pendientes(this.ResumenAgno), el => el.monto);
  }

  // Totales año (facturadas)
  retTotalNetoAgno(): number {
    return this.sumar(this.todasFacturadas(), el => this.neto(el));
  }

  retTotalIVAAgno(): number {
    return this.sumar(this.todasFacturadas(), el => this.iva(el));
  }

  retTotalBrutoAgno(): number {
    return this.sumar(this.todasFacturadas(), el => el.monto);
  }

  // Totales año (proyectadas) — usados en "Total con proyectadas"
  retTotalNetoAgnoProyectadas(): number {
    return this.retTotalNetoProyectadas();
  }

  retTotalIVAAgnoPendientes(): number {
    return this.retTotalIVAProyectadas();
  }

  retTotalBrutoAgnoPendientes(): number {
    return this.retTotalBrutoPendientes();
  }

  // ---------- UI ----------

  toggleMes(mes: tablaResumenAgno) {
    let nombre = '[name="tr-' + mes.mes + '"]'
    $(nombre).toggleClass('myCollapse')
  }

  toggleProyectadas(txtNombre: string) {
    let nombre = '[name="proyectadas"]'
    $(nombre).toggleClass('myCollapse')
  }

}
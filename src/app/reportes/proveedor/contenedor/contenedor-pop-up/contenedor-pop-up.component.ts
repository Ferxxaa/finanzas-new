import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { ReporteVentas } from '../../../../models/nestReportVentas';

interface filaGrupo {
  nombre: string,
  monto: number,
  pct: number,
  color?: string,
  letras?: string,
  fondo?: string
}

// Colores por orden para áreas de negocio (validados para daltonismo hasta 3)
const COLORES_AREA = ['#257de0', '#f47230', '#00b894'];
const COLOR_OTRAS = '#9c9c9c';
const COLORES_TIPO = ['#257de0', '#f47230'];
const COLOR_CENTRO_DEFAULT = '#9c9c9c';

declare var Chart;

@Component({
  selector: 'app-contenedor-pop-up',
  templateUrl: './contenedor-pop-up.component.html',
  styleUrls: ['./contenedor-pop-up.component.css']
})
export class ContenedorPopUpComponent implements OnInit, AfterViewInit, OnDestroy {

  @ViewChild('donaArea') donaArea: ElementRef;
  @ViewChild('donaTipo') donaTipo: ElementRef;
  @ViewChild('donaCentro') donaCentro: ElementRef;

  private charts: any[] = [];
  private vistaLista = false;

  @Input() ResumenAgno: ReporteVentas[];

  @Output() cerrar = new EventEmitter();

  incluirProyectadas = false;

  total = 0;
  cantidad = 0;
  areas: filaGrupo[] = [];
  centros: filaGrupo[] = [];
  tipos: filaGrupo[] = [];
  maxCentro = 0;

  private ventasValidas: ReporteVentas[] = [];

  constructor() { }

  ngOnInit() {
    // Pagadas (4) y pendientes (< 4); anuladas y otros estados fuera
    this.ventasValidas = (this.ResumenAgno || []).filter(el => Number(el.estado) <= 4);
    this.calcular();
  }

  ngAfterViewInit() {
    this.vistaLista = true;
    setTimeout(() => this.dibujar());
  }

  ngOnDestroy() {
    this.destruir();
  }

  setProyectadas(valor: boolean) {
    this.incluirProyectadas = valor;
    this.calcular();
    if (this.vistaLista) { this.dibujar(); }
  }

  // ---------- Donas (Chart.js 2.x) ----------

  private dibujar() {
    this.destruir();
    this.charts.push(this.dona(this.donaArea, this.areas.map(a => a.nombre), this.areas.map(a => a.monto), this.areas.map(a => a.color)));
    this.charts.push(this.dona(this.donaTipo, this.tipos.map(t => t.nombre), this.tipos.map(t => t.monto), COLORES_TIPO));
    this.charts.push(this.dona(this.donaCentro, this.centros.map(c => c.nombre), this.centros.map(c => c.monto),
      this.centros.map(c => c.fondo || COLOR_CENTRO_DEFAULT)));
  }

  private dona(canvas: ElementRef, labels: string[], valores: number[], colores: string[]) {
    if (!canvas) { return null; }
    const total = valores.reduce((a, b) => a + b, 0);
    const pesos = (v: number) => '$ ' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

    return new Chart(canvas.nativeElement.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: valores.map(v => Math.round(v)),
          backgroundColor: colores,
          hoverBackgroundColor: colores,
          borderColor: '#ffffff',
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutoutPercentage: 65,
        animation: { duration: 400 },
        legend: { display: false },
        tooltips: {
          backgroundColor: 'rgba(33, 33, 33, 0.92)',
          bodyFontSize: 12,
          xPadding: 10,
          yPadding: 10,
          callbacks: {
            label: (item, data) => {
              const valor = Number(data.datasets[0].data[item.index]);
              const pct = total ? (valor * 100 / total).toFixed(1).replace('.', ',') : '0';
              return ' ' + data.labels[item.index] + ': ' + pesos(valor) + ' (' + pct + '%)';
            }
          }
        }
      }
    });
  }

  private destruir() {
    this.charts.forEach(c => { if (c && c.destroy) { c.destroy(); } });
    this.charts = [];
  }

  /** Monto en millones para el centro de las donas */
  enMillones(valor: number): string {
    return 'MM$ ' + Math.round(valor / 1000000).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  private calcular() {
    const ventas = this.incluirProyectadas
      ? this.ventasValidas
      : this.ventasValidas.filter(el => Number(el.estado) === 4 || this.tieneFactura(el));

    this.cantidad = ventas.length;
    this.total = ventas.reduce((acc, el) => acc + this.neto(el), 0);

    // ---- Áreas de negocio ----
    let areas = this.agrupar(ventas, el => el.nombreAreaNegocio || 'Sin área');
    if (areas.length > COLORES_AREA.length) {
      const resto = areas.slice(COLORES_AREA.length - 1);
      areas = areas.slice(0, COLORES_AREA.length - 1).concat([{
        nombre: 'Otras',
        monto: resto.reduce((a, f) => a + f.monto, 0),
        pct: resto.reduce((a, f) => a + f.pct, 0)
      }]);
    }
    areas.forEach((a, i) => a.color = a.nombre === 'Otras' ? COLOR_OTRAS : COLORES_AREA[i]);
    this.areas = areas;

    // ---- Centros de costo (con sus colores de la tabla) ----
    const colores = {};
    ventas.forEach((el: any) => {
      const nombre = (el.nombreCentroCosto || '').trim();
      if (nombre && !colores[nombre]) { colores[nombre] = { letras: el.letras, fondo: el.fondo }; }
    });
    this.centros = this.agrupar(ventas, el => (el.nombreCentroCosto || 'Sin centro de costo').trim())
      .filter(c => Math.round(c.monto) !== 0)
      .map(c => ({ ...c, letras: (colores[c.nombre] || {}).letras, fondo: (colores[c.nombre] || {}).fondo }));
    this.maxCentro = this.centros.length ? Math.max(...this.centros.map(c => c.monto)) : 0;

    // ---- Tipo de factura ----
    const afectas = ventas.filter(el => Number(el.tipo) === 5).reduce((a, el) => a + this.neto(el), 0);
    const exentas = ventas.filter(el => Number(el.tipo) !== 5).reduce((a, el) => a + this.neto(el), 0);
    this.tipos = [
      { nombre: 'Afectas', monto: afectas, pct: this.pct(afectas), color: COLORES_TIPO[0] },
      { nombre: 'Exentas', monto: exentas, pct: this.pct(exentas), color: COLORES_TIPO[1] }
    ];
  }

  private agrupar(ventas: ReporteVentas[], clave: (el: any) => string): filaGrupo[] {
    const totales = {};
    ventas.forEach(el => {
      const k = clave(el);
      totales[k] = (totales[k] || 0) + this.neto(el);
    });
    return Object.keys(totales)
      .map(k => ({ nombre: k, monto: totales[k], pct: this.pct(totales[k]) }))
      .sort((a, b) => b.monto - a.monto);
  }

  anchoBarra(monto: number): number {
    return this.maxCentro ? Math.max(1, monto * 100 / this.maxCentro) : 0;
  }

  private pct(valor: number): number {
    return this.total ? valor * 100 / this.total : 0;
  }

  private neto(el: any): number {
    const monto = Number(el.monto) || 0;
    return Number(el.tipo) === 5 ? monto / 1.19 : monto;
  }

  private tieneFactura(el: any): boolean {
    const num = el.numeroFactura;
    return num !== null && num !== undefined && String(num).trim() !== '' && String(num).trim() !== '0';
  }

  Cerrar() {
    this.cerrar.emit({});
  }

}
import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { ReporteVentas } from '../../../models/nestReportVentas';

declare var Chart;

const COLOR_BARRA = '#257de0';
const COLOR_TEXTO = '#666666';
const COLOR_GRILLA = 'rgba(0, 0, 0, 0.06)';
const ALTO_FILA = 30;   // px por centro de costo
const ALTO_MINIMO = 220;

@Component({
  selector: 'app-facturacion-centro-costo',
  templateUrl: './facturacion-centro-costo.component.html',
  styleUrls: ['./facturacion-centro-costo.component.css']
})
export class FacturacionCentroCostoComponent implements AfterViewInit, OnChanges, OnDestroy {

  @Input() ResumenAgno: ReporteVentas[];

  @Output() cerrar = new EventEmitter();

  @ViewChild('canvas') canvas: ElementRef;

  /** Mismo formato de antes ({ datasets, labels }) para app-tabla-resumen-graficos */
  data: any;

  alto = ALTO_MINIMO;

  private chart: any;
  private vistaLista = false;

  constructor() { }

  ngAfterViewInit() {
    this.vistaLista = true;
    setTimeout(() => this.grafico());
  }

  ngOnChanges(cambio: SimpleChanges) {
    if (this.vistaLista && cambio.ResumenAgno) {
      this.grafico();
    }
  }

  ngOnDestroy() {
    if (this.chart) { this.chart.destroy(); }
  }

  private neto(el: any): number {
    const monto = Number(el.monto) || 0;
    return Number(el.tipo) === 5 ? monto / 1.19 : monto;
  }

  grafico() {
    if (!this.canvas || !this.ResumenAgno) { return; }

    // Agrupar por centro de costo y ordenar de mayor a menor
    const totales = {};
    this.ResumenAgno.forEach(el => {
      const centro = (el.nombreCentroCosto || 'Sin centro de costo').trim();
      totales[centro] = (totales[centro] || 0) + this.neto(el);
    });
    const filas = Object.keys(totales)
      .map(centro => ({ label: centro, valor: Math.round(totales[centro]) }))
      .filter(f => f.valor !== 0)
      .sort((a, b) => b.valor - a.valor);

    this.data = {
      datasets: [{ data: filas.map(f => f.valor), backgroundColor: filas.map(() => COLOR_BARRA) }],
      labels: filas.map(f => f.label)
    };

    // El alto crece con la cantidad de centros para que no se apreten las barras
    this.alto = Math.max(ALTO_MINIMO, filas.length * ALTO_FILA + 60);

    const total = filas.reduce((acc, f) => acc + f.valor, 0);
    const pesos = (v: number) => '$ ' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

    if (this.chart) { this.chart.destroy(); }

    // Esperar a que Angular aplique el nuevo alto antes de dibujar
    setTimeout(() => {
      this.chart = new Chart(this.canvas.nativeElement.getContext('2d'), {
        type: 'horizontalBar',
        data: {
          labels: this.data.labels,
          datasets: [{
            label: 'Monto neto',
            data: this.data.datasets[0].data,
            backgroundColor: COLOR_BARRA,
            hoverBackgroundColor: '#1a63b8',
            borderWidth: 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 400 },
          legend: { display: false },
          tooltips: {
            backgroundColor: 'rgba(33, 33, 33, 0.92)',
            bodyFontSize: 12,
            xPadding: 10,
            yPadding: 10,
            callbacks: {
              label: (item) => {
                const valor = Number(item.xLabel);
                const pct = total ? (valor * 100 / total).toFixed(1).replace('.', ',') : '0';
                return ' ' + pesos(valor) + ' (' + pct + '%)';
              }
            }
          },
          scales: {
            xAxes: [{
              gridLines: { color: COLOR_GRILLA, zeroLineColor: 'rgba(0, 0, 0, 0.2)', drawBorder: false },
              ticks: {
                beginAtZero: true,
                fontColor: COLOR_TEXTO,
                fontSize: 11,
                maxTicksLimit: 6,
                callback: (value) => 'MM$ ' + Math.round(Number(value) / 1000000).toLocaleString('es-CL')
              }
            }],
            yAxes: [{
              barPercentage: 0.7,
              categoryPercentage: 0.9,
              gridLines: { display: false },
              ticks: { fontColor: '#191919', fontSize: 12 }
            }]
          }
        }
      });
    });
  }

  Cerrar() {
    this.cerrar.emit({});
  }

}
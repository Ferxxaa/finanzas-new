import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { ReporteVentas } from '../../../models/nestReportVentas';

declare var Chart;

// Colores fijos por orden (validados para daltonismo hasta 3 categorías)
const COLORES = ['#257de0', '#f47230', '#00b894'];
const COLOR_OTROS = '#9c9c9c';
const COLOR_TEXTO = '#666666';

@Component({
  selector: 'app-facturacion-area-negocio',
  templateUrl: './facturacion-area-negocio.component.html',
  styleUrls: ['./facturacion-area-negocio.component.css']
})
export class FacturacionAreaNegocioComponent implements AfterViewInit, OnChanges, OnDestroy {

  @Input() ResumenAgno: ReporteVentas[];

  @Output() cerrar = new EventEmitter();

  @ViewChild('canvas') canvas: ElementRef;

  /** Mismo formato de antes ({ datasets, labels }) para app-tabla-resumen-graficos */
  data: any;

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

    // Agrupar por área y ordenar de mayor a menor
    const totales = {};
    this.ResumenAgno.forEach(el => {
      const area = el.nombreAreaNegocio || 'Sin área';
      totales[area] = (totales[area] || 0) + this.neto(el);
    });
    let filas = Object.keys(totales)
      .map(area => ({ label: area, valor: Math.round(totales[area]) }))
      .sort((a, b) => b.valor - a.valor);

    // Más de 3 áreas: el resto va a "Otras"
    if (filas.length > COLORES.length) {
      const resto = filas.slice(COLORES.length - 1);
      filas = filas.slice(0, COLORES.length - 1)
        .concat([{ label: 'Otras', valor: resto.reduce((acc, f) => acc + f.valor, 0) }]);
    }

    const colores = filas.map((f, i) => f.label === 'Otras' ? COLOR_OTROS : COLORES[i]);

    this.data = {
      datasets: [{ data: filas.map(f => f.valor), backgroundColor: colores }],
      labels: filas.map(f => f.label)
    };

    if (this.chart) { this.chart.destroy(); }
    this.chart = new Chart(this.canvas.nativeElement.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: this.data.labels,
        datasets: [{
          data: this.data.datasets[0].data,
          backgroundColor: colores,
          hoverBackgroundColor: colores,
          borderColor: '#ffffff',
          borderWidth: 2
        }]
      },
      options: opcionesDona()
    });
  }

  Cerrar() {
    this.cerrar.emit({});
  }

}

/** Opciones de dona compartidas (Chart.js 2.x) */
function opcionesDona() {
  const pesos = (v: number) => '$ ' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return {
    responsive: true,
    maintainAspectRatio: false,
    cutoutPercentage: 60,
    animation: { duration: 400 },
    legend: {
      position: 'right',
      labels: { boxWidth: 12, fontColor: COLOR_TEXTO, fontSize: 12, padding: 14 }
    },
    tooltips: {
      backgroundColor: 'rgba(33, 33, 33, 0.92)',
      bodyFontSize: 12,
      xPadding: 10,
      yPadding: 10,
      callbacks: {
        label: (item, data) => {
          const valores: number[] = data.datasets[item.datasetIndex].data;
          const total = valores.reduce((a, b) => a + Number(b), 0);
          const valor = Number(valores[item.index]);
          const pct = total ? (valor * 100 / total).toFixed(1).replace('.', ',') : '0';
          return ' ' + data.labels[item.index] + ': ' + pesos(valor) + ' (' + pct + '%)';
        }
      }
    }
  };
}
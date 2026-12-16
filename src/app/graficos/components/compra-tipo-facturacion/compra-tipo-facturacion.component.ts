import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { ReporteVentas } from '../../../models/nestReportVentas';

declare var Chart;

const COLOR_AFECTAS = '#257de0';
const COLOR_EXENTAS = '#f47230';
const COLOR_TEXTO = '#666666';

@Component({
  selector: 'app-compra-tipo-facturacion',
  templateUrl: './compra-tipo-facturacion.component.html',
  styleUrls: ['./compra-tipo-facturacion.component.css']
})
export class CompraTipoFacturacionComponent implements AfterViewInit, OnChanges, OnDestroy {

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

  grafico() {
    if (!this.canvas || !this.ResumenAgno) { return; }

    const arr = this.ResumenAgno;
    // Afectas: neto = monto / 1.19. Exentas: no llevan IVA, el neto es el monto.
    const afectas = Math.round(arr.filter(el => Number(el.tipo) === 5)
      .reduce((acc, el) => acc + (Number(el.monto) || 0) / 1.19, 0));
    const exentas = Math.round(arr.filter(el => Number(el.tipo) !== 5)
      .reduce((acc, el) => acc + (Number(el.monto) || 0), 0));

    const colores = [COLOR_AFECTAS, COLOR_EXENTAS];

    this.data = {
      datasets: [{ data: [afectas, exentas], backgroundColor: colores }],
      labels: ['Facturas Afectas', 'Facturas Exentas']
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
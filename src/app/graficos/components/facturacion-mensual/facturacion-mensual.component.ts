import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { ReporteVentas, ReporteVentasMonth } from '../../../models/nestReportVentas';
import { reporteVentasService } from '../../../services/Nest/reporteVentas.service';
import { sOrdenComra } from '../../../services/sOrdenComra.service';

declare var Chart;

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Colores de estado (mismos significados que la tabla de facturas emitidas)
const COLOR_PAGADO = '#008a17';
const COLOR_FACTURADO = '#257de0';
const COLOR_PROYECTADO = '#f47230';

// Colores fijos por antigüedad del año: [año actual, año anterior, -2, -3, -4]
const COLORES_AGNOS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'];

const COLOR_TEXTO = '#666666';
const COLOR_GRILLA = 'rgba(0, 0, 0, 0.06)';

@Component({
  selector: 'app-facturacion-mensual',
  templateUrl: './facturacion-mensual.component.html',
  styleUrls: ['./facturacion-mensual.component.css']
})
export class FacturacionMensualComponent implements AfterViewInit, OnChanges, OnDestroy {

  @Input() ResumenAgno: ReporteVentasMonth[];

  @Output() cerrar = new EventEmitter();

  @ViewChild('canvasMensual') canvasMensual: ElementRef;
  @ViewChild('canvasAgnos') canvasAgnos: ElementRef;

  agnoActual = new Date().getFullYear();

  totalPagado = 0;
  totalFacturado = 0;
  totalProyectado = 0;

  cargandoAgnos = false;

  private chartMensual: any;
  private chartAgnos: any;
  private vistaLista = false;

  constructor(
    private OrdenCompra: sOrdenComra,
    private reporteVentasService: reporteVentasService
  ) { }

  ngAfterViewInit() {
    this.vistaLista = true;
    // setTimeout para no cambiar valores del template dentro del mismo ciclo de detección
    setTimeout(() => {
      this.graficoMensual();
      this.getDataGraficoAgnos();
    });
  }

  ngOnChanges(cambio: SimpleChanges) {
    if (this.vistaLista && cambio.ResumenAgno) {
      this.graficoMensual();
    }
  }

  ngOnDestroy() {
    this.destruir(this.chartMensual);
    this.destruir(this.chartAgnos);
  }

  // ---------- Clasificación (igual que facturas-emitidas-agno) ----------

  private tieneFactura(el: any): boolean {
    const num = el.numeroFactura;
    return num !== null && num !== undefined && String(num).trim() !== '' && String(num).trim() !== '0';
  }

  private estadoVenta(el: any): 'pagado' | 'facturado' | 'proyectado' | null {
    const estado = Number(el.estado);
    if (estado === 4) { return 'pagado'; }
    if (estado < 4) { return this.tieneFactura(el) ? 'facturado' : 'proyectado'; }
    return null; // anuladas / otros estados quedan fuera
  }

  private neto(el: any): number {
    const monto = Number(el.monto) || 0;
    return Number(el.tipo) === 5 ? monto / 1.19 : monto;
  }

  private factor(): number {
    return Number(environment.factor) || 1000000;
  }

  // ---------- Gráfico 1: facturación mensual por estado ----------

  graficoMensual() {
    if (!this.canvasMensual || !this.ResumenAgno) { return; }

    const pagado = new Array(12).fill(0);
    const facturado = new Array(12).fill(0);
    const proyectado = new Array(12).fill(0);

    this.ResumenAgno.forEach((mes, i) => {
      (mes.reporteVentas || []).forEach(el => {
        const estado = this.estadoVenta(el);
        const valor = this.neto(el);
        if (estado === 'pagado') { pagado[i] += valor; }
        if (estado === 'facturado') { facturado[i] += valor; }
        if (estado === 'proyectado') { proyectado[i] += valor; }
      });
    });

    const suma = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
    this.totalPagado = suma(pagado);
    this.totalFacturado = suma(facturado);
    this.totalProyectado = suma(proyectado);

    const f = this.factor();
    const enMM = (arr: number[]) => arr.map(v => +(v / f).toFixed(3));

    const barra = (label: string, data: number[], color: string) => ({
      label: label,
      data: enMM(data),
      backgroundColor: color,
      hoverBackgroundColor: color,
      borderColor: '#ffffff',
      borderWidth: 1
    });

    this.destruir(this.chartMensual);
    this.chartMensual = new Chart(this.canvasMensual.nativeElement.getContext('2d'), {
      type: 'bar',
      data: {
        labels: MESES,
        datasets: [
          barra('Pagado', pagado, COLOR_PAGADO),
          barra('Facturado', facturado, COLOR_FACTURADO),
          barra('Proyectado', proyectado, COLOR_PROYECTADO)
        ]
      },
      options: this.opciones(true)
    });
  }

  // ---------- Gráfico 2: comparativo últimos 5 años ----------

  getDataGraficoAgnos(agno: number = this.agnoActual) {
    this.cargandoAgnos = true;
    this.reporteVentasService.getReportByFiveYear(agno).subscribe(
      res => {
        this.cargandoAgnos = false;
        this.graficoAgnos(this.retFormatData(agno, res || []));
      },
      () => { this.cargandoAgnos = false; }
    );
  }

  private retFormatData(agno: number, data: ReporteVentas[]) {
    const f = this.factor();
    const agnos = [agno - 4, agno - 3, agno - 2, agno - 1, agno];

    return agnos.map(elAgno => {
      const offset = agno - elAgno;          // 0 = año actual
      const color = COLORES_AGNOS[offset];
      const esActual = offset === 0;

      const meses = new Array(12).fill(0);
      data.forEach(el => {
        if (!el.fechaPago || this.estadoVenta(el) === null) { return; }
        const fecha = new Date(el.fechaPago);
        if (fecha.getFullYear() === elAgno) {
          meses[fecha.getMonth()] += this.neto(el);
        }
      });

      return {
        label: String(elAgno),
        data: meses.map(v => +(v / f).toFixed(3)),
        borderColor: color,
        backgroundColor: color,
        pointBackgroundColor: color,
        pointBorderColor: '#ffffff',
        pointBorderWidth: 1,
        borderWidth: esActual ? 3 : 2,
        pointRadius: esActual ? 4 : 3,
        pointHoverRadius: 6,
        fill: false,
        lineTension: 0,
        // el año actual se dibuja encima de los demás
        order: esActual ? 0 : 1
      };
    }).reverse(); // año actual primero en la leyenda
  }

  private graficoAgnos(datasets: any[]) {
    if (!this.canvasAgnos) { return; }
    this.destruir(this.chartAgnos);
    this.chartAgnos = new Chart(this.canvasAgnos.nativeElement.getContext('2d'), {
      type: 'line',
      data: { labels: MESES, datasets: datasets },
      options: this.opciones(false)
    });
  }

  // ---------- Opciones comunes (Chart.js 2.x) ----------

  private opciones(apilado: boolean) {
    const f = this.factor();
    const pesos = (v: number) => '$ ' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 400 },
      legend: {
        position: 'top',
        align: 'end',
        labels: { boxWidth: 12, fontColor: COLOR_TEXTO, fontSize: 12, padding: 16 }
      },
      hover: { mode: 'index', intersect: false },
      tooltips: {
        mode: 'index',
        intersect: false,
        backgroundColor: 'rgba(33, 33, 33, 0.92)',
        titleFontSize: 13,
        bodyFontSize: 12,
        footerFontSize: 12,
        xPadding: 10,
        yPadding: 10,
        callbacks: {
          label: (item, data) => {
            const ds = data.datasets[item.datasetIndex];
            return ' ' + ds.label + ': ' + pesos(Number(item.yLabel) * f);
          },
          footer: (items) => {
            if (!apilado) { return ''; }
            const total = items.reduce((acc, it) => acc + Number(it.yLabel), 0);
            return 'Total: ' + pesos(total * f);
          }
        }
      },
      scales: {
        xAxes: [{
          stacked: apilado,
          barPercentage: 0.7,
          categoryPercentage: 0.8,
          gridLines: { display: false },
          ticks: { fontColor: COLOR_TEXTO, fontSize: 12 }
        }],
        yAxes: [{
          stacked: apilado,
          gridLines: { color: COLOR_GRILLA, zeroLineColor: 'rgba(0, 0, 0, 0.2)', drawBorder: false },
          ticks: {
            beginAtZero: true,
            fontColor: COLOR_TEXTO,
            fontSize: 12,
            padding: 8,
            maxTicksLimit: 6,
            callback: (value) => 'MM$ ' + Number(value).toLocaleString('es-CL')
          },
          scaleLabel: { display: true, labelString: 'Millones (neto)', fontColor: COLOR_TEXTO }
        }]
      }
    };
  }

  private destruir(chart: any) {
    if (chart && chart.destroy) { chart.destroy(); }
  }

  Cerrar() {
    this.cerrar.emit({});
  }

}
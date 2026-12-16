import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { ReporteVentas } from '../../../../models/nestReportVentas';

interface filaResumen {
  estado: string,
  color: string,
  facturas: number,
  afectas: number,
  exentas: number,
  montoNeto: number,
  iva: number,
  montoBruto: number,
  esTotal?: boolean
}

@Component({
  selector: 'app-detalle-venta',
  templateUrl: './detalle-venta.component.html',
  styleUrls: ['./detalle-venta.component.css']
})
export class DetalleVentaComponent implements OnInit {

  @Input() ResumenAgno: ReporteVentas[];

  @Output() cerrar = new EventEmitter();

  filas: filaResumen[] = [];

  constructor() { }

  ngOnInit() {
    const ventas = (this.ResumenAgno || []).filter(el => Number(el.estado) <= 4);

    const pagadas = ventas.filter(el => this.estadoVenta(el) === 'pagado');
    const facturadas = ventas.filter(el => this.estadoVenta(el) === 'facturado');
    const proyectadas = ventas.filter(el => this.estadoVenta(el) === 'proyectado');

    const filaPagadas = this.armarFila('Pagadas', '#008a17', pagadas);
    const filaFacturadas = this.armarFila('Facturadas por cobrar', '#257de0', facturadas);
    const filaTotalVentas = this.sumarFilas('Total ventas facturadas', [filaPagadas, filaFacturadas]);
    const filaProyectadas = this.armarFila('Proyectadas (sin factura)', '#f47230', proyectadas);
    const filaTotal = this.sumarFilas('Total con proyectadas', [filaTotalVentas, filaProyectadas]);

    this.filas = [filaPagadas, filaFacturadas, filaTotalVentas, filaProyectadas, filaTotal];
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
    return null;
  }

  // ---------- Cálculos ----------

  private armarFila(estado: string, color: string, ventas: ReporteVentas[]): filaResumen {
    let neto = 0, iva = 0, bruto = 0, afectas = 0, exentas = 0;
    ventas.forEach(el => {
      const monto = Number(el.monto) || 0;
      if (Number(el.tipo) === 5) {
        afectas++;
        neto += monto / 1.19;
        iva += monto / 1.19 * .19;
      } else {
        exentas++;
        neto += monto;
      }
      bruto += monto;
    });
    return { estado, color, facturas: ventas.length, afectas, exentas, montoNeto: neto, iva, montoBruto: bruto };
  }

  private sumarFilas(estado: string, filas: filaResumen[]): filaResumen {
    return filas.reduce((acc, f) => ({
      ...acc,
      facturas: acc.facturas + f.facturas,
      afectas: acc.afectas + f.afectas,
      exentas: acc.exentas + f.exentas,
      montoNeto: acc.montoNeto + f.montoNeto,
      iva: acc.iva + f.iva,
      montoBruto: acc.montoBruto + f.montoBruto
    }), { estado, color: null, facturas: 0, afectas: 0, exentas: 0, montoNeto: 0, iva: 0, montoBruto: 0, esTotal: true } as filaResumen);
  }

  Cerrar() {
    this.cerrar.emit(false);
  }

}
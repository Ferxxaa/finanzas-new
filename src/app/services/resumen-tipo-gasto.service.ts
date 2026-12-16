import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import 'rxjs/add/observable/forkJoin';
import 'rxjs/add/observable/of';
import 'rxjs/add/operator/map';
import 'rxjs/add/operator/catch';

import { environment } from '../../environments/environment';
import { viewReportCentroCostoService } from './sViewReportCentroCosto.service';
import { viewCentroCostoService } from './sViewCentroCosto.service';

export interface ResumenTipoGasto {
  tipos: any[];
  subTipos: any[];
}

/**
 * Resumen de tipos / subtipos de gasto de un centro de costo.
 * Lo usan el "Resumen de tipos de costo" (lista-tipo-gasto) y el detalle del Consolidado (detalle-orden),
 * así ambas pantallas muestran siempre lo mismo que /ViewCentroCosto.
 *
 * - Parte del reporte del backend (tipos y subtipos).
 * - Suma las cajas chicas (tipoOC 7), que el backend no incluye.
 * - Lo que está en la vista y no cae en ningún tipo queda en "SIN CLASIFICAR",
 *   para que el total sea igual a pagos confirmados + proyectados de /ViewCentroCosto.
 *
 * Requiere en el componente: providers: [ResumenTipoGastoService, viewReportCentroCostoService, viewCentroCostoService]
 */
@Injectable()
export class ResumenTipoGastoService {

  static readonly SIN_CLASIFICAR = 'SIN CLASIFICAR';

  constructor(
    private viewReportCentroCostoService: viewReportCentroCostoService,
    private viewCentroCostoService: viewCentroCostoService
  ) { }

  getResumen(idCentroCosto: number): Observable<ResumenTipoGasto> {
    const lista = (obs: Observable<any>) => obs.catch(() => Observable.of([]));

    return Observable.forkJoin(
      lista(this.viewReportCentroCostoService.getViewReportCentroCostoTipoGasto(idCentroCosto)),
      lista(this.viewReportCentroCostoService.getViewReportCentroCostoSubTipoGasto(idCentroCosto)),
      lista(this.viewCentroCostoService.getViewCentroCostoByConfirmados(idCentroCosto)),
      lista(this.viewCentroCostoService.getViewCentroCostoByPendientes(idCentroCosto))
    ).map(([tipos, subTipos, confirmados, pendientes]: any[]) =>
      this.armarResumen(tipos || [], subTipos || [], (confirmados || []).concat(pendientes || []))
    );
  }

  esBolsa(t: any): boolean {
    return this.normal(t && t.nombreTipoGasto).indexOf('BOLSA') === 0;
  }

  // ---------- Armado ----------

  private armarResumen(tiposOriginal: any[], subTiposOriginal: any[], movimientos: any[]): ResumenTipoGasto {
    const tipos = tiposOriginal.map(t => ({ ...t }));
    const subTipos = subTiposOriginal.map(s => ({ ...s }));

    this.agregarCajaChica(tipos, subTipos, movimientos);
    this.agregarSinClasificar(tipos, subTipos, movimientos);
    this.recalcularTotales(tipos, subTipos);

    return { tipos, subTipos };
  }

  /**
   * El reporte del backend no incluye las cajas chicas (tipoOC 7): se suman aquí.
   * - Se cuentan TODAS las cajas chicas no anuladas que muestra la vista (igual que el total del View).
   *   Solo se descarta una repetida si trae el mismo idMovimiento (no null) y el mismo monto.
   * - Si su tipo de gasto existe en el reporte (y no es bolsa) se suman ahí;
   *   si no tiene tipo, es una bolsa o no existe, van a la fila CAJA CHICA.
   */
  private agregarCajaChica(tipos: any[], subTipos: any[], movimientos: any[]) {
    const vistos = {};
    const cajas = (movimientos || []).filter((m: any) => {
      if (!m || !this.esCajaChica(m) || this.esAnulado(m)) { return false; }
      if (m.idMovimiento === null || m.idMovimiento === undefined || m.idMovimiento === '') { return true; }
      const clave = m.idMovimiento + '|' + Math.round(this.num(m.monto));
      if (vistos[clave]) { return false; }
      vistos[clave] = true;
      return true;
    });

    if (!cajas.length) { return; }

    // Fila "CAJA CHICA" que ya trae el reporte, para juntar ahí las cajas chicas
    const subCajaChicaBase = subTipos.find(s => this.normal(s.nombreSubTipoGasto) === 'CAJA CHICA');
    const tipoCajaChicaBase = subCajaChicaBase
      ? tipos.find(t => String(t.idTipoGasto) === String(subCajaChicaBase.idTipoGasto))
      : null;

    // Destino por defecto: la fila CAJA CHICA del reporte, o un tipo "CAJA CHICA" nuevo
    const destinoCajaChica = () => {
      const tipo = tipoCajaChicaBase || this.obtenerTipo(tipos, 'CAJA CHICA', 'caja-chica');
      const sub = this.obtenerSubTipo(subTipos, tipo, subCajaChicaBase ? subCajaChicaBase.nombreSubTipoGasto : 'CAJA CHICA');
      return { tipo, sub };
    };

    const detalleConsola = [];

    cajas.forEach((caja: any) => {
      const nombreTipo = caja.nombreTipoGasto;
      const nombreSub = caja.nombreSubtipoGasto || caja.nombreSubTipoGasto;
      const monto = Math.abs(this.num(caja.monto));

      const tipoExistente = nombreTipo
        ? tipos.find(t => !this.esBolsa(t) && this.normal(t.nombreTipoGasto) === this.normal(nombreTipo))
        : null;
      const subEsCajaChica = this.normal(nombreSub).indexOf('CAJA CHICA') >= 0;
      const tipoEsBolsa = this.normal(nombreTipo).indexOf('BOLSA') >= 0;

      let tipo: any;
      let sub: any;
      if (tipoExistente && !subEsCajaChica && !tipoEsBolsa) {
        // Tiene un tipo / subtipo real del reporte: se suma ahí
        tipo = tipoExistente;
        sub = this.obtenerSubTipo(subTipos, tipo, nombreSub || 'CAJA CHICA');
      } else {
        // Sin tipo, tipo bolsa, tipo inexistente o subtipo "CAJA CHICA ...": a la fila CAJA CHICA
        const destino = destinoCajaChica();
        tipo = destino.tipo;
        sub = destino.sub;
      }

      tipo.monto = this.num(tipo.monto) + monto;
      sub.monto = this.num(sub.monto) + monto;

      detalleConsola.push({
        idMovimiento: caja.idMovimiento,
        fecha: String(caja.fechaPago || '').substring(0, 10),
        descripcion: caja.descripcion,
        tipoOriginal: nombreTipo || '(sin tipo)',
        subTipoOriginal: nombreSub || '(sin subtipo)',
        sumadoEn: tipo.nombreTipoGasto + ' / ' + sub.nombreSubTipoGasto,
        monto: Math.round(monto)
      });
    });

    console.log('[Resumen tipos de costo] Cajas chicas sumadas:', detalleConsola.length,
      '| Total:', detalleConsola.reduce((a, c) => a + c.monto, 0));
    if (console.table) { console.table(detalleConsola); }
  }

  /**
   * Total de la vista (confirmados + proyectados, sin anulados, bolsa incluida) vs total del reporte (bolsas incluidas).
   * La diferencia va a "SIN CLASIFICAR" para que el total sea igual al de /ViewCentroCosto y al Monto Gastado del Consolidado.
   * En consola queda el detalle por tipo para ubicar la diferencia.
   */
  private agregarSinClasificar(tipos: any[], subTipos: any[], movimientos: any[]) {
    const validos = (movimientos || []).filter((m: any) => m && !this.esAnulado(m));

    const totalVista = validos.reduce((acc, m) => acc + Math.abs(this.num(m.monto)), 0);
    const totalReporte = tipos.reduce((acc, t) => acc + this.num(t.monto), 0);
    const diferencia = Math.round(totalVista - totalReporte);

    // ---- Diagnóstico por tipo de gasto ----
    const porTipoVista = {};
    validos.forEach((m: any) => {
      const k = this.normal(m.nombreTipoGasto) || '(SIN TIPO)';
      porTipoVista[k] = (porTipoVista[k] || 0) + Math.abs(this.num(m.monto));
    });
    const porTipoReporte = {};
    tipos.forEach(t => {
      porTipoReporte[this.normal(t.nombreTipoGasto)] = this.num(t.monto);
    });
    const nombres = Object.keys(porTipoVista).concat(Object.keys(porTipoReporte))
      .filter((k, i, arr) => arr.indexOf(k) === i);
    const detalle = nombres.map(k => ({
      tipoGasto: k,
      vista: Math.round(porTipoVista[k] || 0),
      reporte: Math.round(porTipoReporte[k] || 0),
      diferencia: Math.round((porTipoVista[k] || 0) - (porTipoReporte[k] || 0))
    })).filter(d => d.diferencia !== 0);

    if (Math.abs(diferencia) >= 1) {
      console.log('[Resumen tipos de costo] Total vista:', Math.round(totalVista), '| Total reporte:', Math.round(totalReporte), '| Diferencia:', diferencia);
      if (detalle.length && console.table) { console.table(detalle); }
    }
    // ---------------------------------------

    if (Math.abs(diferencia) < 1) { return; }

    const tipo = this.obtenerTipo(tipos, ResumenTipoGastoService.SIN_CLASIFICAR, 'sin-clasificar');
    tipo.monto = this.num(tipo.monto) + diferencia;

    const sub = this.obtenerSubTipo(subTipos, tipo, ResumenTipoGastoService.SIN_CLASIFICAR);
    sub.monto = this.num(sub.monto) + diferencia;
  }

  /** Busca el tipo por nombre; si no existe lo crea antes de las bolsas */
  private obtenerTipo(tipos: any[], nombreTipo: string, idSugerido?: any): any {
    let tipo = tipos.find(t => !this.esBolsa(t) && this.normal(t.nombreTipoGasto) === this.normal(nombreTipo));
    if (!tipo) {
      tipo = {
        idTipoGasto: idSugerido || ('cc-' + this.normal(nombreTipo).replace(/[^A-Z0-9]/g, '')),
        nombreTipoGasto: nombreTipo,
        monto: 0,
        iva: 0,
        boleta: 0,
        total: 0
      };
      const primeraBolsa = tipos.findIndex(t => this.esBolsa(t));
      if (primeraBolsa >= 0) {
        tipos.splice(primeraBolsa, 0, tipo);
      } else {
        tipos.push(tipo);
      }
    }
    return tipo;
  }

  private obtenerSubTipo(subTipos: any[], tipo: any, nombreSub: string): any {
    let sub = subTipos.find(s => String(s.idTipoGasto) === String(tipo.idTipoGasto) &&
      this.normal(s.nombreSubTipoGasto) === this.normal(nombreSub));
    if (!sub) {
      sub = {
        idTipoGasto: tipo.idTipoGasto,
        nombreTipoGasto: tipo.nombreTipoGasto,
        nombreSubTipoGasto: nombreSub,
        monto: 0,
        iva: 0,
        boleta: 0,
        total: 0
      };
      subTipos.push(sub);
    }
    return sub;
  }

  /** Total sin bolsa y % de subtipos (las bolsas mantienen su total) */
  private recalcularTotales(tipos: any[], subTipos: any[]) {
    const totalSinBolsa = tipos.filter(t => !this.esBolsa(t)).reduce((acc, t) => acc + this.num(t.monto), 0);
    tipos.forEach(t => {
      if (!this.esBolsa(t)) {
        t.total = totalSinBolsa;
        t.iva = this.num(t.iva);
        t.boleta = this.num(t.boleta);
      }
    });

    subTipos.forEach(s => {
      const padre = tipos.find(t => String(t.idTipoGasto) === String(s.idTipoGasto));
      if (padre && !this.esBolsa(padre)) {
        s.total = this.num(padre.monto);
        s.iva = this.num(s.iva);
        s.boleta = this.num(s.boleta);
      }
    });
  }

  // ---------- Helpers ----------

  private normal(v: any): string {
    return String(v || '').trim().replace(/\s+/g, ' ').toUpperCase();
  }

  private num(v: any): number {
    const n = Number(v);
    return isNaN(n) ? 0 : n;
  }

  private esAnulado(m: any): boolean {
    return Number(m.estado) === Number(environment.estadoEP.Anulado);
  }

  private esCajaChica(m: any): boolean {
    return Number(m.tipoOC) === Number(environment.tiposOC.cajaChica);
  }

}
import { Component, OnInit, Input, Output, EventEmitter } from '@angular/core';
import { Observable } from 'rxjs';
import 'rxjs/add/observable/forkJoin';
import 'rxjs/add/observable/of';
import 'rxjs/add/operator/map';
import 'rxjs/add/operator/catch';
import 'rxjs/add/operator/shareReplay';

import { environment } from '../../../../environments/environment';
import { reportCentroCostoInterface } from '../../../models/nestReportCentroCostoInterface';
import { sGastos } from '../../../services/sGastos.service';
import { sOrdenComra } from '../../../services/sOrdenComra.service';
import { viewReportCentroCostoService } from '../../../services/sViewReportCentroCosto.service';
import { viewCentroCostoService } from '../../../services/sViewCentroCosto.service';

declare var $: any;

@Component({
  selector: 'app-lista-tipo-gasto',
  templateUrl: './lista-tipo-gasto.component.html',
  styleUrls: ['./lista-tipo-gasto.component.css'],
  providers: [
    sGastos,
    sOrdenComra,
    viewReportCentroCostoService,
    viewCentroCostoService
  ]
})
export class ListaTipoGastoComponent implements OnInit {

  @Input() idCentroCosto: number;
  @Output() cerrar = new EventEmitter;

  reportTipoGasto$: Observable<reportCentroCostoInterface[]>;
  reportSubTipoGasto$: Observable<reportCentroCostoInterface[]>;

  TiposGastos: Array<any>;
  listTipoGasto: Array<any>;
  sumaTipos: number;

  constructor(
    private _sGastos: sGastos,
    private _sOrdenCompra: sOrdenComra,
    private viewReportCentroCostoService: viewReportCentroCostoService,
    private viewCentroCostoService: viewCentroCostoService
  ) {
    this.TiposGastos = [];
    this.listTipoGasto = [];
  }

  ngOnInit() {
    const lista = (obs: Observable<any>) => obs.catch(() => Observable.of([]));

    const data$ = Observable.forkJoin(
      lista(this.viewReportCentroCostoService.getViewReportCentroCostoTipoGasto(this.idCentroCosto)),
      lista(this.viewReportCentroCostoService.getViewReportCentroCostoSubTipoGasto(this.idCentroCosto)),
      lista(this.viewCentroCostoService.getViewCentroCostoByConfirmados(this.idCentroCosto)),
      lista(this.viewCentroCostoService.getViewCentroCostoByPendientes(this.idCentroCosto))
    ).map(([tipos, subTipos, confirmados, pendientes]: any[]) =>
      this.agregarCajaChica(tipos || [], subTipos || [], (confirmados || []).concat(pendientes || []))
    ).shareReplay(1);

    this.reportTipoGasto$ = data$.map(d => d.tipos);
    this.reportSubTipoGasto$ = data$.map(d => d.subTipos);
  }

  /**
   * El reporte del backend no incluye las cajas chicas (tipoOC 7).
   * Se suman aquí a su tipo / subtipo de gasto y se recalculan totales y porcentajes.
   */
  private agregarCajaChica(tiposOriginal: any[], subTiposOriginal: any[], movimientos: any[]): { tipos: any[], subTipos: any[] } {
    const tipos = tiposOriginal.map(t => ({ ...t }));
    const subTipos = subTiposOriginal.map(s => ({ ...s }));

    const normal = (v: any): string => String(v || '').trim().replace(/\s+/g, ' ').toUpperCase();
    const num = (v: any): number => { const n = Number(v); return isNaN(n) ? 0 : n; };
    const esBolsa = (t: any): boolean => normal(t.nombreTipoGasto).indexOf('BOLSA') === 0;

    // Cajas chicas no anuladas, sin duplicados
    const vistos = {};
    const cajas = (movimientos || []).filter((m: any) => {
      if (!m || Number(m.tipoOC) !== Number(environment.tiposOC.cajaChica)) { return false; }
      if (Number(m.estado) === Number(environment.estadoEP.Anulado)) { return false; }
      const clave = [m.idMovimiento, String(m.fechaPago || '').substring(0, 10), Math.round(num(m.monto))].join('|');
      if (vistos[clave]) { return false; }
      vistos[clave] = true;
      return true;
    });

    if (!cajas.length) {
      return { tipos: tiposOriginal, subTipos: subTiposOriginal };
    }

    // Fila "CAJA CHICA" que ya trae el reporte (subtipo exacto), para juntar ahí todas las cajas chicas
    const subCajaChicaBase = subTipos.find(s => normal(s.nombreSubTipoGasto) === 'CAJA CHICA');
    const tipoCajaChicaBase = subCajaChicaBase
      ? tipos.find(t => String(t.idTipoGasto) === String(subCajaChicaBase.idTipoGasto))
      : null;

    cajas.forEach((caja: any) => {
      let nombreTipo = caja.nombreTipoGasto || 'CAJA CHICA';
      let nombreSub = caja.nombreSubtipoGasto || caja.nombreSubTipoGasto || 'CAJA CHICA';
      const monto = Math.abs(num(caja.monto));

      // Cualquier subtipo "CAJA CHICA ..." (ej. CAJA CHICA OFICINA) se suma en la fila CAJA CHICA
      if (normal(nombreSub).indexOf('CAJA CHICA') >= 0 && tipoCajaChicaBase) {
        nombreTipo = tipoCajaChicaBase.nombreTipoGasto;
        nombreSub = subCajaChicaBase.nombreSubTipoGasto;
      }

      // Tipo de gasto
      let tipo = tipos.find(t => !esBolsa(t) && normal(t.nombreTipoGasto) === normal(nombreTipo));
      if (!tipo) {
        tipo = {
          idTipoGasto: caja.idTipoGasto || ('cc-' + normal(nombreTipo).replace(/[^A-Z0-9]/g, '')),
          nombreTipoGasto: nombreTipo,
          monto: 0,
          iva: 0,
          boleta: 0,
          total: 0
        };
        const primeraBolsa = tipos.findIndex(t => esBolsa(t));
        if (primeraBolsa >= 0) {
          tipos.splice(primeraBolsa, 0, tipo);
        } else {
          tipos.push(tipo);
        }
      }
      tipo.monto = num(tipo.monto) + monto;

      // Sub tipo de gasto
      let sub = subTipos.find(s => String(s.idTipoGasto) === String(tipo.idTipoGasto) &&
        normal(s.nombreSubTipoGasto) === normal(nombreSub));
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
      sub.monto = num(sub.monto) + monto;
    });

    // Total sin bolsa = suma de los tipos que no son bolsa (las bolsas mantienen su total)
    const totalSinBolsa = tipos.filter(t => !esBolsa(t)).reduce((acc, t) => acc + num(t.monto), 0);
    tipos.forEach(t => {
      if (!esBolsa(t)) {
        t.total = totalSinBolsa;
        t.iva = num(t.iva);
        t.boleta = num(t.boleta);
      }
    });

    // El % del subtipo es sobre el monto de su tipo
    subTipos.forEach(s => {
      const padre = tipos.find(t => String(t.idTipoGasto) === String(s.idTipoGasto));
      if (padre && !esBolsa(padre)) {
        s.total = num(padre.monto);
        s.iva = num(s.iva);
        s.boleta = num(s.boleta);
      }
    });

    return { tipos, subTipos };
  }

  mapSubTipoGastoValor(subTipo, ocArr, tipoGasto): Object {
    let subcentro = ocArr.filter(el => el.subTipoGasto == subTipo && (el.tipoGasto ? el.tipoGasto.nombre : null) == tipoGasto.nombre && el.Estado == 2)
    let valor = subcentro.reduce((acc, subcentro) => acc + subcentro.estadosPagos.reduce((acc, el) => acc + (el.estado <= 4 ? el.monto : 0), 0), 0)
    return { nombre: subTipo, valor: valor }
  }

  Cerrar() {
    this.cerrar.emit();
  }

  abrir(id) {
    $('#' + id).toggleClass("h0");
  }

}
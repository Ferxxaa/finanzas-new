import { Component, OnInit, Input, Output, EventEmitter } from '@angular/core';
import { Observable } from 'rxjs';
import 'rxjs/add/operator/map';
import 'rxjs/add/operator/shareReplay';

import { reportCentroCostoInterface } from '../../../models/nestReportCentroCostoInterface';
import { sGastos } from '../../../services/sGastos.service';
import { sOrdenComra } from '../../../services/sOrdenComra.service';
import { viewReportCentroCostoService } from '../../../services/sViewReportCentroCosto.service';
import { viewCentroCostoService } from '../../../services/sViewCentroCosto.service';
import { ResumenTipoGastoService } from '../../../services/resumen-tipo-gasto.service';

declare var $: any;

@Component({
  selector: 'app-lista-tipo-gasto',
  templateUrl: './lista-tipo-gasto.component.html',
  styleUrls: ['./lista-tipo-gasto.component.css'],
  providers: [
    sGastos,
    sOrdenComra,
    viewReportCentroCostoService,
    viewCentroCostoService,
    ResumenTipoGastoService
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
    private resumenTipoGastoService: ResumenTipoGastoService
  ) {
    this.TiposGastos = [];
    this.listTipoGasto = [];
  }

  ngOnInit() {
    // Misma lógica que el detalle del Consolidado (ResumenTipoGastoService)
    const data$ = this.resumenTipoGastoService.getResumen(this.idCentroCosto).shareReplay(1);

    this.reportTipoGasto$ = data$.map(d => d.tipos);
    this.reportSubTipoGasto$ = data$.map(d => d.subTipos);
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
import { Component, OnInit, ViewChild } from '@angular/core';
import { sProfesionales } from '../../../services/sProfesionales.service';
import { mCajaChica } from '../../../models/mCajaChica';
import { sCentroCosto } from '../../../services/sCentroCosto.service';
import { sCajaChica } from './../../../services/sCajaChica'
import { mProfesional } from '../../../models/mProfesional';
import { sCorreo } from '../../../services/sCorreo.service';
import { sGastos } from '../../../services/sGastos.service';
import { mGastos } from '../../../models/mGastos';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Profesional } from '../../../models/nestProfesional';
import { profesionalService } from '../../../services/Nest/profesionalesService.service';
import { tipoGastoService } from '../../../services/sTipoGasto.service';
import { TipoGasto } from '../../../models/nestTipoGasto';
import { centroCostoService } from '../../../services/sCentroCostoNest.service';
import { CentroCosto } from '../../../models/nestCentroCosto';
import { SubTipoGasto } from '../../../models/nestSubTipoGasto';
import { subTipoGastoService } from '../../../services/sSubTipoGasto.service';
import { CajaChica } from '../../../models/nestCajaChica';
import { cajaChicaService } from '../../../services/Nest/cajaChicaService.service';
import { environment } from '../../../../environments/environment';
import { ResumenProfesionalComponent } from '../resumen-profesional/resumen-profesional.component';
import { etiquetaGastoService } from '../../../services/sEtiquetaGasto.service';

declare var Swal: any;

@Component({
  selector: 'app-caja-chica',
  templateUrl: './caja-chica.component.html',
  styleUrls: ['./caja-chica.component.css'],
  providers: [
    profesionalService,
    tipoGastoService,
    subTipoGastoService,
    centroCostoService,
    cajaChicaService,
    sCentroCosto,
    sCajaChica,
    sGastos,
    sCorreo,
    sProfesionales,
    etiquetaGastoService
  ]
})
export class CajaChicaComponent implements OnInit {

  @ViewChild(ResumenProfesionalComponent) ResumenProfesionalComponent: ResumenProfesionalComponent;

  cajaChica: CajaChica;
  //Select
  profesionalId: string;
  centroCostoId: string;
  tipoGastoId: string;
  //Async
  centroCosto$: Observable<CentroCosto[]>;
  profesionales$: Observable<Profesional[]>;
  gastos$: Observable<TipoGasto[]>;
  subTipoGasto$: Observable<SubTipoGasto[]>;

  timeoutIdProf: number;

  subTipoGasto
  //loading
  loading: boolean;
  persona: Profesional;
  etiquetasGastos$: Observable<any[]>;

  constructor(
    private profesionalService: profesionalService,
    private tipoGastoService: tipoGastoService,
    private subTipoGastoService: subTipoGastoService,
    private centroCostoService: centroCostoService,
    private cajaChicaService: cajaChicaService,
    private _sCajaChica: sCajaChica,
    private _sCorreo: sCorreo,
    private etiquetaGastoService: etiquetaGastoService,
  ) {
    this.limpiar()
    this.loading = false;
    this.profesionales$ = this.profesionalService.getProfesionales();
    this.gastos$ = this.tipoGastoService.getTiposGastos();
    this.subTipoGasto$ = this.subTipoGastoService.getSubTiposGastos();
    this.cargarCentrosCosto();
    this.etiquetasGastos$ = this.etiquetaGastoService.getEtiquetasGastos();
  }

  limpiar() {
    this.cajaChica = { idCajaChica: null, monto: null, tipo: 1, descripcion: null, estado: 1, nombreAdjunto: null, isActive: true, fechaCreacion: new Date(), etiquetaGasto: 0 }
    this.profesionalId = null;
    this.centroCostoId = null;
    this.timeoutIdProf = null;
    this.persona = null;
  }

  /** Carga solo los centros de costo activos */
  cargarCentrosCosto() {
    this.centroCosto$ = this.centroCostoService.getCentroCosto().pipe(
      map((centros: CentroCosto[]) => (centros || []).filter(cc => this.esCentroCostoActivo(cc)))
    );
  }

  private esCentroCostoActivo(cc: any): boolean {
    if (!cc) return false;
    const valor = cc.isActive !== undefined ? cc.isActive : cc.activo;
    // Si el back no manda el campo, se asume activo
    if (valor === undefined || valor === null) return true;
    return !(valor === false || valor === 0 || valor === '0' || valor === 'false');
  }

  reloadProfesional() {
    this.profesionales$ = this.profesionalService.getProfesionales();
    this.ResumenProfesionalComponent.init();
  }

  ngOnInit() { }

  selectTipoGasto(idTipoGasto: any) {
    if (typeof this.cajaChica.tipoGasto == "number")
      this.subTipoGasto$ = this.subTipoGastoService.getSubTipoGastoByIdTipoGasto(this.cajaChica.tipoGasto);
  }

  valida(): boolean {
    if (!this.cajaChica.profesional) {
      Swal.fire(
        "Caja chica",
        "Debe seleccionar un profesional",
        "error"
      );
      return false
    }
    if (this.cajaChica.monto < 1) {
      Swal.fire(
        "Caja chica",
        "No se puede agregar una caja chica con saldo 0 o menor",
        "error"
      );
      return false
    }
    if (!this.cajaChica.centroCosto) {
      Swal.fire(
        "Caja chica",
        "Debe seleccionar un Centro de costo",
        "error"
      );
      return false
    }
    return true
  }

  abrirRendicion() {
    if (typeof this.cajaChica.profesional == "number")
      this.profesionalService.getProfesionalById(this.cajaChica.profesional).subscribe(res => this.persona = res);
  }

  cerrarRendicion(persona: Profesional) {
    this.persona = null;
    this.cajaChica.profesional = 0;
    this.ResumenProfesionalComponent.init()
    setTimeout(() => {
      this.cajaChica.profesional = persona.idProfesional
    }, 200);
  }

  reloadResumen() {
    this.ResumenProfesionalComponent.init()
  }

  /****** CRUD ******/

  agregarCajaChica() {
    if (this.valida()) {
      if (!this.cajaChica.descripcion || !this.cajaChica.descripcion.trim()) {
        this.cajaChica.descripcion = 'Caja chica ' + new Date().toISOString();
      }

      const etiquetaSeleccionada = Number(this.cajaChica.etiquetaGasto) || 0;
      const descripcionCajaChica = this.cajaChica.descripcion;
      const idCreadorCajaChica = Number((localStorage.usuario && JSON.parse(localStorage.usuario).idUsuario) || 0);
      const idCentroCostoCajaChica = this.cajaChica.centroCosto as any;
      const tipoMovimientoCajaChica = 2;

      this.cajaChicaService.addCajaChica(this.cajaChica).subscribe(res => {
        let idMovimientoCreado = null;

        if (res) {
          idMovimientoCreado = res.idCajaChica || null;
        }

        if (etiquetaSeleccionada) {
          this.etiquetaGastoService
            .asignarEtiquetaBuscandoMovimiento(
              descripcionCajaChica,
              idCreadorCajaChica,
              etiquetaSeleccionada,
              Number(idCentroCostoCajaChica) || undefined,
              tipoMovimientoCajaChica,
              Number(idMovimientoCreado) || undefined
            )
            .subscribe();
        }

        Swal.fire(
          "Caja chica",
          "Se ha registrado un nuevo ingreso de Caja chica para " + res.profesional.nombreProfesional,
          "success"
        );
        this.limpiar();
      });
    }
  }

  enviaCorreoGuardar(cajaChica: CajaChica) {
    this.ResumenProfesionalComponent.init();
    this._sCorreo.postCuentas({
      subject: 'Caja chica',
      para: environment.correoNotificacion,
      messaje: `Estimado,<br><br>Informamos a Ud que se ha creado una caja chica para su gestión
        <br><br>
        <table><tr><td>Descripción : </td><td>${cajaChica.descripcion}</td></tr>
        <tr><td>Centro Costo : </td><td>${this.cajaChica.centroCosto}</td></tr>
        <tr><td>Monto : </td><td>$ ${cajaChica.monto}</td></tr>
        <tr><td>Persona : </td><td>${cajaChica.profesional}</td></tr>
        </table>
        <br><br>
        <a href='http://finanzas.trazas-nbi.com/CajaChica' target='_blank'>Caja Chica<a>`
    }).subscribe(el => {
      Swal.fire(
        "Caja chica",
        "Se ha registrado un nuevo ingreso de Caja chica para " + cajaChica.profesional,
        "success"
      );
      this.limpiar();
    });
  }

}
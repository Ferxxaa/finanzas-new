import { Component, OnInit, Output, EventEmitter, Input } from "@angular/core";
import { Observable } from "rxjs/Observable";

//Modelo
import { mBolsa, Pagos } from "../../../models/mBolsa";
import { mSubCentroCosto } from "../../../models/mSubCentroCosto";
import { CentroCosto } from "../../../models/nestCentroCosto";
import { TipoGasto } from "../../../models/nestTipoGasto";
import { Bolsa, BolsaAdd } from "../../../models/nestBolsa";
import { PagosBolsa, PagosBolsaAdd } from "../../../models/nestPagosBolsa";

//Servicio
import { comunesFechas } from "../../../share/fechas";
import { tipoGastoService } from "../../../services/sTipoGasto.service";
import { bolsaService } from "../../../services/Nest/bolsaService.service";

declare var $: any;
declare var Swal: any;

@Component({
  selector: "app-config-bolsas",
  templateUrl: "./config-bolsas.component.html",
  styleUrls: ["./config-bolsas.component.css"],
  providers: [comunesFechas, tipoGastoService, bolsaService],
})
export class ConfigBolsasComponent implements OnInit {
  @Input() centroCosto: CentroCosto;
  @Output() cerrar = new EventEmitter();

  //Desplegables en HTML
  total: number;
  montoOtasBolsas: number;
  pagosTotal: number;
  pagosTotalGastado: number;
  pagosTotalDisponible: number;
  subCentro: mSubCentroCosto;
  txtBotonGuardar: string;

  //Objeto
  bolsa: BolsaAdd;
  // bolsas$: Observable<Bolsa[]>;
  bolsas: Bolsa[];
  tiposUtilizados: string[];

  //Pagos
  cantPagos: number;

  //CheckBox
  TiposGastos: TipoGasto[];

  //Async
  TiposGastos$: Observable<TipoGasto[]>;

  constructor(
    private _comunesFechas: comunesFechas,
    private tipoGastoService: tipoGastoService,
    private bolsaService: bolsaService
  ) {
    this.txtBotonGuardar = "Guardar"
  }

  /** Los montos pueden venir del backend como texto ("150000"): con "+" se concatenan en vez de sumar. */
  private num(valor: any): number {
    const n = Number(valor);
    return isFinite(n) ? n : 0;
  }

  /** Deja monto y gastado de cada pago como número. */
  private normalizarPagos(pagos: any[]): any[] {
    (pagos || []).forEach(p => {
      p.monto = p.monto === null || p.monto === undefined || p.monto === '' ? null : this.num(p.monto);
      p.gastado = this.num(p.gastado);
    });
    return pagos || [];
  }

  limpiar() {
    this.cantPagos = 1;
    this.bolsa = this.bolsaService.init();
    this.bolsa.centroCosto = this.centroCosto.idCentroCosto;
    this.bolsa.areaNegocio = this.centroCosto.areaNegocio.idAreaNegocio;
    this.normalizarPagos(this.bolsa.pagosBolsa);
    this.pagosTotal = 0;
    this.pagosTotalGastado = 0;
    this.pagosTotalDisponible = 0;
    this.montoOtasBolsas = 0;
    this.tiposUtilizados = [];
    $("[name='chkTipoDato']").prop("checked", false);
    this.tipoGastoService.getTiposGastos().subscribe(res => {
      this.TiposGastos = res;
    });
    this.bolsaService.getBolsaByIdCentroCosto(this.centroCosto.idCentroCosto).subscribe(res => {
      this.bolsas = res || [];
      this.bolsas.forEach(b => this.normalizarPagos(b.pagosBolsa));
      this.calcTotalPagosBolsa(this.bolsa.tipoBolsa);
      this.calcPagosTotal();
    });
  }

  ngOnInit() {
    // console.log(this.centroCosto);
    // this.cargaTipoGastos();
    this.limpiar();

    // this.cargaDatosCentroCostoABolsa(this.centroCosto);
    // this.valorSubCentro(this.centroCosto._id, this.centroCosto.subCentroCosto)
  }

  /********************** Primera Carga de Pagina **********************/

  // valorSubCentro(idCentroCosto: string, subCentro: string) {
  //   this._sCentroCosto.getCentroCostobyID(idCentroCosto).subscribe(centroCosto => {
  //     this.subCentro = centroCosto.subCentroCosto.find(subCentroCosto => subCentroCosto.nombre == subCentro)
  //     // console.log(this.subCentro);
  //   })
  // }

  private calcTotalPagosBolsa(tipoBolsa: number) {
    if (this.bolsas) {
      this.montoOtasBolsas = this.otrasBolsas(tipoBolsa).reduce((acc, el) => acc + this.calcTotalBolsa(el.pagosBolsa), 0)
    }
  }

  calcTotalBolsa(pagosBolsa: PagosBolsa[]): number {
    return (pagosBolsa || []).reduce((acc, el) => acc + this.num(el.monto), 0)
  }

  // cargaDatosCentroCostoABolsa(_centroCosto) {
  //   let { _id, centroCosto, subCentroCosto } = _centroCosto;
  //   this.bolsa.idCentroCosto = _id;
  //   this._sCentroCosto.getCentroCostobyID(_id).subscribe((centroCosto) => {
  //     // console.log(centroCosto)
  //     this.bolsa.subCentroCosto = {
  //       ...centroCosto.subCentroCosto.find(
  //         (subCentro) => subCentro.nombre == subCentroCosto
  //       ),
  //     };
  //     delete centroCosto.subCentroCosto;
  //     this.bolsa.CentroCosto = { ...centroCosto };
  //     this.cargaBolsas(
  //       this.bolsa.idCentroCosto,
  //       this.bolsa.subCentroCosto.nombre
  //     );
  //   });
  // }

  // cargaBolsas(idCentroCosto: string, subCentroCosto: string) {
  //   this._sBolsas
  //     .getBolsasIdCentroCosto(idCentroCosto, subCentroCosto)
  //     .subscribe((bolsas) => {
  //       this.bolsas = bolsas;
  //       // console.log(bolsas);
  //       this.descuentaTotalOtrasBolsas(this.bolsa.tipoBolsa);
  //     });
  // }

  // cargaBolsasPromise(idCentroCosto: string, subCentroCosto: string) {
  //   return new Promise((resolve, reject) => {
  //     this._sBolsas
  //       .getBolsasIdCentroCosto(idCentroCosto, subCentroCosto)
  //       .subscribe(
  //         (bolsas) => {
  //           this.bolsas = bolsas;
  //           this.descuentaTotalOtrasBolsas(this.bolsa.tipoBolsa);
  //           resolve(bolsas);
  //         },
  //         (err) => {
  //           reject(err);
  //         }
  //       );
  //   });
  // }

  private otrasBolsas(tipoBolsa: number): Bolsa[] {
    return (this.bolsas || []).filter((bolsa) => Number(bolsa.tipoBolsa) !== Number(tipoBolsa));
  }

  tipoUtilizadoOtraBolsa(tipoBolsa: number, tipoGasto: string): boolean {
    if (this.bolsas) {
      let otrosTiposGasto: string[];
      otrosTiposGasto = this.otrasBolsas(tipoBolsa).reduce((acc, el) => acc.concat(el.tipoGastos || []), []).map(el => el.nombreTipoGasto);
      return otrosTiposGasto.includes(tipoGasto);
    }
    return false;
  }

  validateFecha(fechaPago: Date): boolean {
    // Pago nuevo sin fecha: tiene que poder editarse (antes new Date(null) = 1970 y quedaba bloqueado)
    if (!fechaPago) return true;
    const month = new Date().getMonth();
    const pagoMonth = new Date(fechaPago).getMonth();
    const year = new Date().getFullYear();
    const pagoYear = new Date(fechaPago).getFullYear();
    if (pagoYear < year) return false;
    if (pagoMonth < month && pagoYear <= year) return false;
    return true
  }

  // descuentaTotalOtrasBolsas(tipoBolsa: number) {
  //   this.montoOtrasBolsas = 0;
  //   let otrasBolsas: Array<mBolsa>;
  //   otrasBolsas = this.bolsas.filter((bolsa) => bolsa.tipoBolsa != tipoBolsa);
  //   // console.log(otrasBolsas);
  //   otrasBolsas.forEach((bolsa) => {
  //     bolsa.pagos.forEach((pago) => {
  //       this.montoOtrasBolsas += pago.monto;
  //     });
  //   });
  //   // console.log(this.montoOtrasBolsas);
  //   this._comunesFechas.calendario();
  // }

  /********************** Funciones en pag **********************/
  addTipoGasto(index: number, nombre: string) {
    let checker: any = document.getElementById('chkTipoDato' + index);
    if (!this.bolsa.tipoGastos) this.bolsa.tipoGastos = [];
    if (checker.checked) {
      const yaEsta = this.bolsa.tipoGastos.some(el => el.nombreTipoGasto == nombre);
      if (!yaEsta) this.bolsa.tipoGastos.push(this.TiposGastos.find(el => el.nombreTipoGasto == nombre));
    } else {
      const index = this.bolsa.tipoGastos.findIndex((el) => el.nombreTipoGasto == nombre);
      // Si no está, findIndex da -1 y splice(-1) borraba el ÚLTIMO tipo de gasto
      if (index > -1) this.bolsa.tipoGastos.splice(index, 1);
    }
  }

  calcPagosTotal() {
    const pagos = (this.bolsa && this.bolsa.pagosBolsa) || [];
    this.pagosTotal = pagos.reduce((acc, el) => acc + this.num(el.monto), 0);
    this.pagosTotalGastado = pagos.reduce((acc, el) => acc + this.num(el.gastado), 0);
    this.pagosTotalDisponible = pagos.reduce((acc, el) => acc + (this.num(el.monto) - this.num(el.gastado)), 0);
  }

  /** Se llama en cada tecla del monto: el saldo del encabezado se actualiza al tiro, no recién al salir del campo. */
  onCambioMonto(pago: any, valor: any) {
    pago.monto = valor === null || valor === undefined || valor === '' ? null : this.num(valor);
    this.calcPagosTotal();
  }

  checkTipoGastoActivo() {
    if (this.bolsa.tipoGastos && this.TiposGastos)
      this.bolsa.tipoGastos.forEach((tipoGasto) => {
        const indexTipoGasto: number = this.TiposGastos.findIndex((allTiposGastos) => allTiposGastos.nombreTipoGasto == tipoGasto.nombreTipoGasto)
        $("#chkTipoDato" + indexTipoGasto).prop("checked", true);
      });
  }

  bolsaActiva(tipoBolsaValor: any) {
    // El select entrega texto ("1"): se pasa a número para comparar y guardar bien
    const tipoBolsa = Number(tipoBolsaValor) || 0;
    const activa: Bolsa = (this.bolsas || []).find(el => Number(el.tipoBolsa) === tipoBolsa)
    if (activa)
      this.bolsa = {
        ...this.bolsa,
        pagosBolsa: this.normalizarPagos(this.bolsaService.parsePagosBolsaToPagosBolsa(activa.pagosBolsa)),
        // Copia: si no, al marcar/desmarcar se modificaba la bolsa original aunque no guardaras
        tipoGastos: [...(activa.tipoGastos || [])],
        idBolsa: activa.idBolsa
      }
    else {
      this.bolsa = this.bolsaService.init();
      this.normalizarPagos(this.bolsa.pagosBolsa);
    }
    this.bolsa.centroCosto = this.centroCosto.idCentroCosto;
    this.bolsa.areaNegocio = this.centroCosto.areaNegocio.idAreaNegocio;
    this.bolsa.tipoBolsa = tipoBolsa;
    this.cantPagos = this.bolsa.pagosBolsa.length;
    $("[name='chkTipoDato']").prop("checked", false);
    this.calcTotalPagosBolsa(this.bolsa.tipoBolsa);
    this.calcPagosTotal();
    // Esperar a que Angular dibuje las filas nuevas: si no, los calendarios no existen todavía
    // y las fechas quedaban vacías (y al salir del campo se borraba la fecha del pago).
    setTimeout(() => {
      this._comunesFechas.calendario();
      this.despliegaEstadosPagos();
      this.checkTipoGastoActivo();
    });
  }

  private despliegaEstadosPagos() {
    this.bolsa.pagosBolsa.forEach((pago, i) => {
      if (!pago.fechaPago) return;
      this._comunesFechas.DespliegaFechaDateAdd1("#txtFecha" + i, new Date(pago.fechaPago));
    });
  }

  corrigeSaldoInicial(pagos: Pagos[]) {
    // console.log(pagos);
    // pagos.forEach(pagos => {
    //   pagos.monto -= pagos.gastado;
    // });
  }

  /********************** Pagos **********************/
  asignaFechas(i) {
    const calendario = $("#txtFecha" + i);
    const texto = calendario.val();
    // Si el campo quedó vacío no se pisa la fecha que ya tenía el pago
    if (!texto || !this.bolsa.pagosBolsa[i]) return;
    const fecha = this._comunesFechas.stringToFecha(texto);
    if (fecha && !isNaN(new Date(fecha).getTime())) {
      this.bolsa.pagosBolsa[i].fechaPago = fecha;
    }
  }

  agregaPagos() {
    this.cantPagos = Math.max(1, Math.floor(Number(this.cantPagos) || 1));
    const nuevos: number[] = [];
    if (this.cantPagos < this.bolsa.pagosBolsa.length) {
      this.bolsa.pagosBolsa.splice(this.cantPagos);
    } else {
      for (let i = this.bolsa.pagosBolsa.length; i < this.cantPagos; i++) {
        this.bolsa.pagosBolsa.push({ fechaPago: null, monto: null, gastado: 0, isActive: true, idPagoBolsa: null, fechaCreacion: new Date() });
        if (this.bolsa.pagosBolsa[i - 1] && this.bolsa.pagosBolsa[i - 1].fechaPago) {
          this.bolsa.pagosBolsa[i].fechaPago = new Date(this.bolsa.pagosBolsa[i - 1].fechaPago);
          nuevos.push(i);
        }
      }
    }
    this.calcPagosTotal();
    // Las filas nuevas recién existen en el DOM después de este ciclo
    setTimeout(() => {
      this._comunesFechas.calendario();
      nuevos.forEach(i => {
        if (this.bolsa.pagosBolsa[i] && this.bolsa.pagosBolsa[i].fechaPago) {
          this._comunesFechas.DespliegaFechaDate("#txtFecha" + i, new Date(this.bolsa.pagosBolsa[i].fechaPago));
        }
      });
    });
  }

  confirmEliminar(bolsa: Bolsa) {
    Swal.fire({
      title: 'Eliminar bolsa',
      text: "¿Esta seguro de eliminar esta bolsa?",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Eliminar'
    }).then((result) => {
      if (result.value) {
        this.eliminar(bolsa)
      }
    })
  }

  /********************** Salir **********************/
  cancelar() {
    this.cerrar.emit();
  }

  /********************** CRUD **********************/

  validar(): boolean {
    if (!this.bolsa.pagosBolsa.length) {
      Swal.fire("Bolsas", "Debe tener pagos", "error");
      return false;
    }
    if (!Number(this.bolsa.tipoBolsa)) {
      Swal.fire("Bolsas", "Debe seleccionar una bolsa", "error");
      return false;
    }
    this.calcTotalPagosBolsa(this.bolsa.tipoBolsa);
    this.calcPagosTotal();
    if (this.saldoDisponible < 0) {
      Swal.fire(
        "Bolsas",
        "El total no puede quedar en saldo negativo",
        "error"
      );
      return false;
    }
    if (this.pagosTotal <= 0) {
      Swal.fire(
        "Bolsas",
        "No se pueden guardar montos con resultado 0 o menor",
        "error"
      );
      return false;
    }
    if (this.valFechas(this.bolsa.pagosBolsa)) {
      Swal.fire("Bolsas", "Debe ingresar todas las fechas de proyección", "error");
      return false;
    }
    if (this.bolsa.pagosBolsa.some(p => this.num(p.monto) < this.num(p.gastado))) {
      Swal.fire("Bolsas", "Un pago no puede tener un monto menor a lo ya gastado", "error");
      return false;
    }
    return true;
  }

  valFechas(pagosArray: PagosBolsaAdd[]): boolean {
    let bol: boolean = false;
    pagosArray.forEach((pago) => {
      if (!pago.fechaPago) {
        bol = true;
        return true;
      }
    });
    return bol;
  }

  corrigePagos() {
    this.bolsa.pagosBolsa.forEach((pago) => {
      pago.monto = pago.monto + pago.gastado;
    });
  }

  /** Saldo del centro de costo: programado − otras bolsas − esta bolsa (siempre como número). */
  get saldoDisponible(): number {
    if (!this.centroCosto) return 0;
    return this.num(this.centroCosto.montoProgramado) - this.num(this.montoOtasBolsas) - this.num(this.pagosTotal);
  }

  guardar() {
    if (this.validar()) {
      this.txtBotonGuardar = "Guardando"
      this.bolsa.tipoBolsa = Number(this.bolsa.tipoBolsa);
      this.bolsaService.addBolsa(this.bolsa).subscribe(res => {
        this.txtBotonGuardar = "Guardar";
        Swal.fire(
          "Bolsas",
          "Se ha guardado de forma correcta la Bolsa",
          "success"
        );
        this.limpiar();
      }, err => {
        // Antes, si fallaba, el botón quedaba pegado en "Guardando..." y no se avisaba nada
        this.txtBotonGuardar = "Guardar";
        console.error('Error al guardar la bolsa:', err);
        Swal.fire("Bolsas", "No se pudo guardar la bolsa. Intenta de nuevo.", "error");
      })
      //   this.eliminaPagosVacios();
      //   this.corrigePagos();
      //   this.bolsa.subCentroCosto.montoProgramado = this.subCentro.montoProgramado
      //   if (!this.bolsa._id) {
      //     this._sBolsas.postBolsa(this.bolsa).subscribe((bolsa) => {
      //       this.cargaBolsas(
      //         this.bolsa.idCentroCosto,
      //         this.bolsa.subCentroCosto.nombre
      //       );
      //       this.bolsa = bolsa;
      //       this.despliegaEstadosPagos()
      //       this.txtBotonGuardar = "Guardar";
      //       Swal.fire(
      //         "Bolsas",
      //         "Se ha configurado de forma correcta la Bolsa",
      //         "success"
      //       );
      //       this.corrigeSaldoInicial(this.bolsa.pagos);
      //     });
      //   } else {
      //     this._sBolsas.putBolsa(this.bolsa).subscribe((bolsa) => {
      //       this.cargaBolsas(
      //         this.bolsa.idCentroCosto,
      //         this.bolsa.subCentroCosto.nombre
      //       );
      //       this.bolsa = bolsa;
      //       this.despliegaEstadosPagos();
      //       this.txtBotonGuardar = "Guardar";
      //       Swal.fire(
      //         "Bolsas",
      //         "Se ha actualizado de forma correcta la Bolsa",
      //         "success"
      //       );
      //       this.corrigeSaldoInicial(this.bolsa.pagos);
      //     });
      //   }
    }
  }

  eliminar(bolsa: Bolsa) {
    this.bolsaService.delBolsaById(bolsa.idBolsa).subscribe(res => {
      this.limpiar();
      Swal.fire(
        "Bolsas",
        "Se ha eliminado la Bolsa seleccionada",
        "success"
      );
    }, err => {
      console.error('Error al eliminar la bolsa:', err);
      Swal.fire("Bolsas", "No se pudo eliminar la bolsa. Intenta de nuevo.", "error");
    });
    // console.log(bolsa);
    // this._sBolsas.deleteBolsa(bolsa)
    //   .subscribe(eliminar => {
    //     this.cargaBolsas(
    //       bolsa.idCentroCosto,
    //       bolsa.subCentroCosto.nombre
    //     );
    //     this.bolsa.tipoBolsa = 0;
    //     this.bolsaActiva(0)
    //     Swal.fire(
    //       "Bolsas",
    //       "Se ha eliminado la Bolsa seleccionada",
    //       "success"
    //     );
    //   });
  }
}
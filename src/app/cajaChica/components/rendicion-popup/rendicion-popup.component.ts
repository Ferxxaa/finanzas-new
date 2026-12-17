import { Component, OnInit, Output, EventEmitter, Input, HostListener } from '@angular/core';
import { mCentroCosto } from '../../../models/mCentroCosto';
import { sCentroCosto } from '../../../services/sCentroCosto.service';
import { Observable } from 'rxjs';
import { sCajaChica } from '../../../services/sCajaChica';
import { sCotizacion } from '../../../services/sCotizacion.service';
import { centroCostoService } from '../../../services/sCentroCostoNest.service';
import { CentroCosto } from '../../../models/nestCentroCosto';
import { CajaChica } from '../../../models/nestCajaChica';
import { Profesional } from '../../../models/nestProfesional';
import { cajaChicaService } from '../../../services/Nest/cajaChicaService.service';

declare var Swal: any;

@Component({
  selector: 'app-rendicion-popup',
  templateUrl: './rendicion-popup.component.html',
  styleUrls: ['./rendicion-popup.component.css'],
  providers: [
    sCotizacion
  ]
})
export class RendicionPopupComponent implements OnInit {

  @Input() persona: Profesional;
  @Output() salir = new EventEmitter();

  centroCosto$: Observable<mCentroCosto[]>;
  centrsoCosto$: Observable<CentroCosto[]>;

  cajaChica: CajaChica;

  loading: boolean;

  //Select
  centroCostoId: string;

  // Adjunto
  archivo: File = null;
  arrastrando = false;

  // Validación
  intentoGuardar = false;

  constructor(
    private centroCostoService: centroCostoService,
    private cajaChicaService: cajaChicaService,
    private _sCentroCosto: sCentroCosto,
    private _sCajaChica: sCajaChica,
    private _sCotizacion: sCotizacion
  ) {
    this.centrsoCosto$ = this.centroCostoService.getCentroCosto();
    this.cajaChica = { idCajaChica: null, monto: null, tipo: 2, descripcion: null, estado: 1, nombreAdjunto: null, isActive: true, fechaCreacion: new Date() }
    this.loading = false;
  }

  ngOnInit() {
    this.cajaChica.profesional = this.persona.idProfesional;
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (!this.loading) this.cerrar();
  }

  /****** Adjunto ******/

  seleccionarArchivo(files: FileList) {
    if (files && files.length) {
      this.archivo = files[0];
      this.cajaChica.nombreAdjunto = this.archivo.name;
    }
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.arrastrando = true;
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.arrastrando = false;
    this.seleccionarArchivo(event.dataTransfer && event.dataTransfer.files);
  }

  quitarArchivo() {
    this.archivo = null;
    this.cajaChica.nombreAdjunto = null;
    const input = document.getElementById('fileupload1') as HTMLInputElement;
    if (input) input.value = '';
  }

  tamanoArchivo(bytes: number): string {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  /****** Acciones ******/

  cerrar() {
    this.salir.emit(this.persona);
  }

  valida(): boolean {
    this.intentoGuardar = true;
    return Number(this.cajaChica.monto) > 0 && !!this.archivo;
  }

  guardar() {
    if (this.loading || !this.valida()) return;

    if (!this.cajaChica.descripcion || !this.cajaChica.descripcion.trim()) {
      const hoy = new Date();
      const dd = ('0' + hoy.getDate()).slice(-2);
      const mm = ('0' + (hoy.getMonth() + 1)).slice(-2);
      this.cajaChica.descripcion = 'Rendición ' + dd + '-' + mm + '-' + hoy.getFullYear();
    }

    this.loading = true;
    this.centrsoCosto$.subscribe(centros => {
      const rendicion = (centros || []).find(el => el.nombreCentroCosto == "Rendición");
      this.cajaChica.centroCosto = rendicion;

      this._sCotizacion.AdjuntarArchivo(this.archivo).then((res: any) => {
        this.cajaChica.nombreAdjunto = res.files.adjuntar.originalFilename;
        this.cajaChicaService.addCajaChica(this.cajaChica).subscribe(cajaChica => {
          this.loading = false;
          Swal.fire(
            "Rendición",
            "Se ha registrado una nueva rendición de Caja chica para " + this.persona.nombreProfesional,
            "success"
          );
          this.cerrar();
        }, () => this.errorGuardar());
      }).catch(() => this.errorGuardar('No se pudo subir el archivo adjunto'));
    }, () => this.errorGuardar());
  }

  private errorGuardar(mensaje: string = 'No se pudo registrar la rendición') {
    this.loading = false;
    Swal.fire("Rendición", mensaje, "error");
  }

}
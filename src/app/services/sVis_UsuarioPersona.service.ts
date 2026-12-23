import { Injectable } from '@angular/core';
import { Http, Response, Headers, RequestMethod, RequestOptions } from '@angular/http';
import { Observable } from 'rxjs/Observable';
import { environment } from "../../environments/environment";
import { mVis_UsuarioPersona } from '../models/mVis_UsuarioPersona';

declare var jQuery: any;
declare var $: any;

@Injectable()

export class sVis_UsuarioPersona{

    constructor(
        public _http : Http
    ){}

    /**
     * El backend de Cloud Run manda "idusuario" en minúscula y la app lee "idUsuario".
     * Acepta los dos formatos, así sigue funcionando cuando lo corrijan en el backend.
     */
    private normalizar(data: any): any {
        if (Array.isArray(data)) {
            return data.map(el => this.normalizar(el));
        }
        if (data && typeof data === 'object' && data.idUsuario === undefined && data.idusuario !== undefined) {
            return { ...data, idUsuario: data.idusuario };
        }
        return data;
    }

    getVis_UsuarioPersona(): Observable<mVis_UsuarioPersona[]>{
        return this._http.get(environment.url+'Vis_UsuarioPersona').map((res: Response) => this.normalizar(res.json()));
    }

    fetchVis_UsuarioPersona(){
        return fetch(environment.url+'Vis_UsuarioPersona')
            .then(res => res.json())
            .then(data => this.normalizar(data));
    }

    getVis_UsuarioPersonabyID(_id:number): Observable<mVis_UsuarioPersona>{
        console.log(environment.url+'Vis_UsuarioPersona/'+_id);
        return this._http.get(environment.url+'Vis_UsuarioPersona/'+_id).map((res: Response) => this.normalizar(res.json()));
    }

    getVis_UsuarioPersonabyidUsuario(_idUsuario:number): Observable<any>{
        return this._http.get(environment.url+'Vis_UsuarioPersona/GetVis_UsuarioPersonabyidUsuario/idUsuario='+_idUsuario).map((res: Response) => this.normalizar(res.json()));
    }

    getVis_UsuarioPersonabynombre(_nombre:string): Observable<any>{
        return this._http.get(environment.url+'Vis_UsuarioPersona/GetVis_UsuarioPersonabynombre/nombre='+_nombre).map((res: Response) => this.normalizar(res.json()));
    }

    getVis_UsuarioPersonabypaterno(_paterno:string): Observable<any>{
        return this._http.get(environment.url+'Vis_UsuarioPersona/GetVis_UsuarioPersonabypaterno/paterno='+_paterno).map((res: Response) => this.normalizar(res.json()));
    }

    getVis_UsuarioPersonabymaterno(_materno:string): Observable<any>{
        return this._http.get(environment.url+'Vis_UsuarioPersona/GetVis_UsuarioPersonabymaterno/materno='+_materno).map((res: Response) => this.normalizar(res.json()));
    }

    getVis_UsuarioPersonabysexo(_sexo:string): Observable<any>{
        return this._http.get(environment.url+'Vis_UsuarioPersona/GetVis_UsuarioPersonabysexo/sexo='+_sexo).map((res: Response) => this.normalizar(res.json()));
    }

    getVis_UsuarioPersonabyactivo(_activo:boolean): Observable<any>{
        return this._http.get(environment.url+'Vis_UsuarioPersona/GetVis_UsuarioPersonabyactivo/activo='+_activo).map((res: Response) => this.normalizar(res.json()));
    }
}
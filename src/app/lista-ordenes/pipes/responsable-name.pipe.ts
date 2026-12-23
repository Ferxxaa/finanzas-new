import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'responsableName'
})
export class ResponsableNamePipe implements PipeTransform {

  transform(idResponsable: number, responsables: Array<any>): any {
    if (idResponsable && responsables){
      const responsable = responsables.find(el => el && el.idUsuario == idResponsable)
      // Si el usuario no viene en la lista se muestra "—", para no cortar el dibujo de la tabla
      if (!responsable) {
        return '—'
      }
      return [responsable.nombre, responsable.paterno].filter(el => el).join(' ') || '—'
    }
    if (idResponsable){
      return idResponsable
    }
    return null;
  }

}
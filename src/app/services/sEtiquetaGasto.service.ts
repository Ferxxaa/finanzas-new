import { Injectable } from '@angular/core';
import { Http, Response } from '@angular/http';
import { Observable } from 'rxjs/Observable';
import 'rxjs/add/observable/of';
import 'rxjs/add/observable/forkJoin';
import 'rxjs/add/operator/mergeMap';
import 'rxjs/add/operator/shareReplay';
import 'rxjs/add/operator/map';
import 'rxjs/add/operator/catch';
import 'rxjs/add/observable/throw';
import * as firebase from 'firebase';
import { EtiquetaGasto } from '../models/nestEtiquetaGasto';
import { environment } from '../../environments/environment';
import { sVis_UsuarioPersona } from './sVis_UsuarioPersona.service';
import { SCuentaCorrienteService } from './s-cuenta-corriente.service';

/**
 * Caché COMPARTIDO entre todas las instancias del servicio.
 * El servicio se declara en "providers" de varios componentes (cada uno crea su propia instancia),
 * así que un caché por instancia se perdía al cerrar/abrir un detalle y se volvía a bajar
 * allRelationShip (~16 MB) cada vez. Con este caché se baja una vez y dura TTL_MS.
 */
interface EntradaCache { obs: Observable<any>; hora: number; }
const CACHE_ETIQUETAS: { [clave: string]: EntradaCache } = {};
const TTL_MS = 10 * 60 * 1000;          // 10 minutos
const TTL_USUARIOS_MS = 30 * 60 * 1000; // 30 minutos

@Injectable()
export class etiquetaGastoService {
    private firebaseCollection = 'finanza-etiquetas-gastos';
    private counterDoc = 'counters/finanza-etiquetas-gastos';
    private relacionesCollection = 'finanza-etiquetas-relaciones';

    constructor(
        private http: Http,
        private usuarioService: sVis_UsuarioPersona,
        private cuentaCorrienteService: SCuentaCorrienteService
    ) { }

    /** Devuelve el observable cacheado (compartido) o lo crea. Si falla, no queda cacheado el error. */
    private cache<T>(clave: string, crear: () => Observable<T>, ttl: number = TTL_MS): Observable<T> {
        const entrada = CACHE_ETIQUETAS[clave];
        if (entrada && (Date.now() - entrada.hora) < ttl) {
            return entrada.obs;
        }
        const obs = crear()
            .catch((err) => {
                delete CACHE_ETIQUETAS[clave];
                return Observable.throw(err);
            })
            .shareReplay(1);
        CACHE_ETIQUETAS[clave] = { obs: obs, hora: Date.now() };
        return obs;
    }

    private invalidar(...claves: string[]) {
        claves.forEach((clave) => delete CACHE_ETIQUETAS[clave]);
    }

    /** Fuerza a volver a pedir todo (ej. botón refrescar). */
    limpiarCache() {
        Object.keys(CACHE_ETIQUETAS).forEach((clave) => delete CACHE_ETIQUETAS[clave]);
    }

    /**
     * Empieza a bajar en segundo plano lo pesado del detalle de etiquetas
     * (allRelationShip, cuenta corriente, cajas chicas, usuarios), para que al abrir
     * un centro de costo ya esté listo.
     */
    precargarDetalleEtiquetas() {
        const silencio = () => { };
        this.getEtiquetasGastos().subscribe(silencio, silencio);
        this.getEtiquetasRelaciones().subscribe(silencio, silencio);
        this.getCuentaCorrienteConfirmadosCache().subscribe(silencio, silencio);
        this.getCuentaCorrientePendientesCache().subscribe(silencio, silencio);
        this.getCajasChicas().subscribe(silencio, silencio);
        this.getUsuarios().subscribe(silencio, silencio);
        this.getMovimientos().subscribe(silencio, silencio);
    }

    init(idCentroCosto?: number): EtiquetaGasto {
        return { idEtiquetaGasto: null, nombreEtiqueta: null, isActive: true, fechaCreacion: new Date(), idCentroCosto: idCentroCosto };
    }

    getEtiquetasGastos(): Observable<EtiquetaGasto[]> {
        return this.cache<EtiquetaGasto[]>('etiquetas', () => this.leerEtiquetasFirebase());
    }

    private leerEtiquetasFirebase(): Observable<EtiquetaGasto[]> {
        const firebaseDb = this.getFirebaseDb();

        return Observable.create((observer) => {
            firebaseDb.collection(this.firebaseCollection).get()
                .then((snapshot) => {
                    const etiquetas = (snapshot.docs || []).map((doc) => {
                        const data = doc.data();
                        return {
                            ...data,
                            idEtiquetaGasto: data.idEtiquetaGasto || null,
                            fechaCreacion: data.fechaCreacion && data.fechaCreacion.toDate ? data.fechaCreacion.toDate() : new Date(data.fechaCreacion || Date.now())
                        } as EtiquetaGasto;
                    });
                    observer.next(etiquetas);
                    observer.complete();
                })
                .catch((error) => {
                    console.error('Error al obtener etiquetas de Firebase:', error);
                    observer.error(error);
                });
        });
    }

    addEtiquetaGasto(etiqueta: EtiquetaGasto): Observable<EtiquetaGasto> {
        const firebaseDb = this.getFirebaseDb();

        return Observable.create((observer) => {
            const counterRef = firebaseDb.doc(this.counterDoc);

            firebaseDb.runTransaction((transaction) => {
                return transaction.get(counterRef).then((counterSnap) => {
                    const lastId = counterSnap.exists ? Number(counterSnap.data().lastId || 0) : 0;
                    const nextId = lastId + 1;

                    transaction.set(counterRef, { lastId: nextId }, { merge: true });

                    etiqueta.idEtiquetaGasto = nextId;
                    etiqueta.fechaCreacion = new Date();

                    const nuevoDocRef = firebaseDb.collection(this.firebaseCollection).doc();
                    transaction.set(nuevoDocRef, {
                        ...etiqueta,
                        fechaCreacion: etiqueta.fechaCreacion
                    });

                    return nextId;
                });
            }).then((nextId) => {
                this.invalidar('etiquetas');
                console.log('Etiqueta guardada en Firebase con id único:', nextId, etiqueta.nombreEtiqueta);
                observer.next(etiqueta);
                observer.complete();
            }).catch((error) => {
                console.error('Error al guardar etiqueta en Firebase (transacción):', error);
                observer.error(error);
            });
        });
    }

    updateEtiquetaGasto(etiqueta: EtiquetaGasto): Observable<EtiquetaGasto> {
        const firebaseDb = this.getFirebaseDb();

        return Observable.create((observer) => {
            if (!etiqueta || !etiqueta.idEtiquetaGasto) {
                observer.next(null);
                observer.complete();
                return;
            }

            firebaseDb.collection(this.firebaseCollection)
                .where('idEtiquetaGasto', '==', Number(etiqueta.idEtiquetaGasto))
                .get()
                .then((snapshot) => {
                    const docs = snapshot.docs || [];
                    if (!docs.length) {
                        observer.next(null);
                        observer.complete();
                        return;
                    }

                    const doc = docs[0];
                    const updatePayload = {
                        nombreEtiqueta: etiqueta.nombreEtiqueta,
                        idCentroCosto: etiqueta.idCentroCosto,
                        isActive: etiqueta.isActive !== undefined ? etiqueta.isActive : true,
                        fechaCreacion: doc.data().fechaCreacion || new Date()
                    };

                    return doc.ref.update(updatePayload);
                })
                .then(() => {
                    this.invalidar('etiquetas');
                    observer.next(etiqueta);
                    observer.complete();
                })
                .catch((error) => {
                    console.error('Error al actualizar etiqueta en Firebase:', error);
                    observer.error(error);
                });
        });
    }

    deleteEtiquetaGasto(idEtiquetaGasto: number): Observable<boolean> {
        const firebaseDb = this.getFirebaseDb();

        return Observable.create((observer) => {
            if (!idEtiquetaGasto) {
                observer.next(false);
                observer.complete();
                return;
            }

            Promise.all([
                firebaseDb.collection(this.firebaseCollection).where('idEtiquetaGasto', '==', Number(idEtiquetaGasto)).get(),
                firebaseDb.collection(this.relacionesCollection).where('etiquetaGasto', '==', Number(idEtiquetaGasto)).get()
            ]).then(([etiquetasSnapshot, relacionesSnapshot]) => {
                const batch = firebaseDb.batch();

                (etiquetasSnapshot.docs || []).forEach((doc) => batch.delete(doc.ref));
                (relacionesSnapshot.docs || []).forEach((doc) => batch.delete(doc.ref));

                return batch.commit();
            }).then(() => {
                this.invalidar('etiquetas', 'relaciones');
                observer.next(true);
                observer.complete();
            }).catch((error) => {
                console.error('Error al eliminar etiqueta:', error);
                observer.next(false);
                observer.complete();
            });
        });
    }

    asignarEtiquetaAMovimiento(idMovimiento: number, etiquetaGasto: number): Observable<any> {
        const firebaseDb = this.getFirebaseDb();
        return Observable.create((observer) => {
            if (!idMovimiento || !etiquetaGasto) {
                observer.next(null);
                observer.complete();
                return;
            }
            firebaseDb.collection(this.relacionesCollection).doc('movimiento_' + idMovimiento).set({
                idMovimiento: idMovimiento,
                etiquetaGasto: etiquetaGasto,
                fechaCreacion: new Date()
            }, { merge: true }).then(() => {
                this.invalidar('relaciones');
                console.log('Relación etiqueta-movimiento guardada:', idMovimiento, etiquetaGasto);
                observer.next(true);
                observer.complete();
            }).catch((error) => {
                console.error('Error al guardar relación etiqueta-movimiento:', error);
                observer.error(error);
            });
        });
    }

    asignarEtiquetaBuscandoMovimiento(
        descripcion: string,
        idCreador: number,
        etiquetaGasto: number,
        idCentroCosto?: number,
        tipoMovimiento?: number,
        idMovimientoCreado?: number
    ): Observable<any> {
        if (!etiquetaGasto) {
            return Observable.of(null);
        }

        if (idMovimientoCreado) {
            return this.asignarEtiquetaAMovimiento(Number(idMovimientoCreado), Number(etiquetaGasto));
        }

        return this.http.get(environment.nest + 'v1/movimiento/allRelationShip')
            .map((res: Response) => res.json() || [])
            .flatMap((movimientos: any[]) => {
                // Ya se bajó fresco: se deja en el caché compartido para que el resto no lo vuelva a pedir
                CACHE_ETIQUETAS['movimientos'] = { obs: Observable.of(movimientos || []), hora: Date.now() };
                const fechaAhora = Date.now();
                const descripcionNormalizada = (descripcion || '').trim();

                const candidatos = (movimientos || []).filter((m: any) => {
                    const mismoCreador = Number(m.idCreador) === Number(idCreador);
                    const mismoTipo = tipoMovimiento === undefined || Number(m.tipo) === Number(tipoMovimiento);
                    const centroMovimiento = (m.centroCosto && typeof m.centroCosto === 'object') ? Number(m.centroCosto.idCentroCosto) : Number(m.centroCosto);
                    const mismoCentro = idCentroCosto === undefined || Number(centroMovimiento) === Number(idCentroCosto);

                    if (descripcionNormalizada) {
                        return mismoCreador && mismoTipo && mismoCentro && (m.descripcion === descripcionNormalizada || m.descripcion === descripcion);
                    }

                    const fechaMovimiento = new Date(m.fechaCreacion || m.fecha || 0).getTime();
                    const diferenciaMs = Math.abs(fechaMovimiento - fechaAhora);
                    return mismoCreador && mismoTipo && mismoCentro && diferenciaMs <= 60000;
                });

                if (!candidatos.length) {
                    console.warn('No se encontró el movimiento recién creado para vincular la etiqueta. Descripción:', descripcion, 'idCreador:', idCreador, 'centroCosto:', idCentroCosto);
                    return Observable.of(null);
                }

                const masReciente = candidatos.reduce((a, b) => Number(a.idMovimiento) > Number(b.idMovimiento) ? a : b);
                return this.asignarEtiquetaAMovimiento(masReciente.idMovimiento, etiquetaGasto);
            });
    }

    getEtiquetasRelaciones(): Observable<{ [idMovimiento: number]: number }> {
        return this.cache<{ [idMovimiento: number]: number }>('relaciones', () => this.leerRelacionesFirebase());
    }

    private leerRelacionesFirebase(): Observable<{ [idMovimiento: number]: number }> {
        const firebaseDb = this.getFirebaseDb();
        return Observable.create((observer) => {
            firebaseDb.collection(this.relacionesCollection).get()
                .then((snapshot) => {
                    const mapa = {};
                    (snapshot.docs || []).forEach((doc) => {
                        const data = doc.data();
                        if (data.idMovimiento) {
                            mapa[Number(data.idMovimiento)] = Number(data.etiquetaGasto);
                        }
                    });
                    observer.next(mapa);
                    observer.complete();
                })
                .catch((error) => {
                    console.error('Error al obtener relaciones etiqueta-movimiento:', error);
                    observer.next({});
                    observer.complete();
                });
        });
    }

    getDetalleEtiquetas(idCentroCosto?: number): Observable<any[]> {
        return Observable.forkJoin(
            this.getEtiquetasGastos(),
            this.getEtiquetasRelaciones(),
            this.getMovimientosPorCentroCosto(idCentroCosto),
            this.getCajasChicas(),
            this.getUsuarios(),
            this.getMovimientos().catch(() => Observable.of([]))
        ).map(([etiquetas, relaciones, movimientosVista, cajasChicas, usuarios, movimientosFull]) => {

            const centroDeMovimiento = (m: any): number => (m && m.centroCosto && typeof m.centroCosto === 'object')
                ? Number(m.centroCosto.idCentroCosto)
                : Number(m ? (m.centroCosto !== undefined ? m.centroCosto : m.idCentroCosto) : NaN);

            const esTipoIngreso = (tipo: any): boolean => Number(tipo) === 3 || Number(tipo) === 5;

            // Ingresos/contratos completos: TODOS sus estados de pago (cobrados + pendientes),
            // no solo lo que trae la cuenta corriente (que deja fuera lo ya cobrado).
            const ingresosCompletos = (movimientosFull || [])
                .filter((m: any) => m && esTipoIngreso(m.tipo) &&
                    (idCentroCosto === undefined || idCentroCosto === null || centroDeMovimiento(m) === Number(idCentroCosto)))
                .map((m: any) => ({
                    ...m,
                    estadoPago: m.estadoPago || m.estadosPago || m.estadoPagos || []
                }))
                .filter((m: any) => (m.estadoPago || []).length);

            const idsIngresosCompletos = {};
            ingresosCompletos.forEach((m: any) => { idsIngresosCompletos[Number(m.idMovimiento)] = true; });

            // Se quitan las filas parciales de esos ingresos para no contarlos dos veces.
            const movimientos = (movimientosVista || [])
                .filter((m: any) => !(esTipoIngreso(m.tipo) && idsIngresosCompletos[Number(m.idMovimiento)]))
                .concat(ingresosCompletos);

            // DEBUG temporal (borrar cuando cuadre)
            console.log('[Etiquetas] ingresos completos centro', idCentroCosto, ingresosCompletos.map((m: any) => ({
                idMovimiento: m.idMovimiento,
                descripcion: m.descripcion,
                etiqueta: m.etiquetaGasto || relaciones[Number(m.idMovimiento)] || null,
                estadosPago: (m.estadoPago || []).map((p: any) => ({ estado: p.estado, monto: p.monto }))
            })));

            const usuariosMap = {};
            (usuarios || []).forEach((u: any) => {
                const nombreCompleto = [u.nombre, u.paterno].filter(Boolean).join(' ');
                usuariosMap[Number(u.idUsuario)] = nombreCompleto || ('Usuario ' + u.idUsuario);
            });

            const nombreEtiquetaPorId = (etiquetaId: number): string => {
                const etiqueta = (etiquetas || []).find(el => Number(el.idEtiquetaGasto) === Number(etiquetaId));
                return etiqueta ? etiqueta.nombreEtiqueta : 'Etiqueta ' + etiquetaId;
            };

            const montosPorEstado = (registro: any): { pendiente: number, pagado: number } => {
                const pagos = registro && registro.estadoPago ? registro.estadoPago : [];
                return (pagos || []).reduce((acc, pago) => {
                    if (!pago || Number(pago.estado) === 5) {
                        // Anulado: no suma
                        return acc;
                    }
                    if (Number(pago.estado) === 4) {
                        acc.pagado += Number(pago.monto || 0);
                    } else {
                        acc.pendiente += Number(pago.monto || 0);
                    }
                    return acc;
                }, { pendiente: 0, pagado: 0 });
            };

            const extraerCentroCosto = (registro: any): { id: number, nombre: string } => {
                if (registro.centroCosto && typeof registro.centroCosto === 'object') {
                    return {
                        id: Number(registro.centroCosto.idCentroCosto),
                        nombre: registro.centroCosto.nombreCentroCosto || ('Centro de Costo ' + registro.centroCosto.idCentroCosto)
                    };
                }
                const id = Number(registro.centroCosto);
                return { id: id, nombre: 'Centro de Costo ' + id };
            };

            const coincideCentroCosto = (centroCostoId: number): boolean => {
                if (idCentroCosto === undefined || idCentroCosto === null) {
                    return true;
                }
                return Number(centroCostoId) === Number(idCentroCosto);
            };

            const tipoLabelMovimiento = (tipo: number): string => {
                switch (Number(tipo)) {
                    case 1: return 'Orden de Compra';
                    case 2: return 'Egreso';
                    case 3: return 'Ingreso';
                    case 5: return 'Contrato';
                    default: return 'Otro';
                }
            };

            const nombreTipoGastoMovimiento = (mov: any): string => {
                if (mov && mov.tipoGasto) {
                    const tipoGasto = mov.tipoGasto;
                    if (tipoGasto.nombreTipoGasto) {
                        return tipoGasto.nombreTipoGasto;
                    }
                    if (tipoGasto.nombre) {
                        return tipoGasto.nombre;
                    }
                }
                return tipoLabelMovimiento(mov && mov.tipo ? mov.tipo : 0);
            };

            const nombreSubTipoGastoMovimiento = (mov: any): string => {
                if (mov && mov.subTipoGasto) {
                    const subTipo = mov.subTipoGasto;
                    if (subTipo.nombreSubTipoGasto) {
                        return subTipo.nombreSubTipoGasto;
                    }
                    if (subTipo.nombreSubtipoGasto) {
                        return subTipo.nombreSubtipoGasto;
                    }
                    if (subTipo.nombre) {
                        return subTipo.nombre;
                    }
                }
                return null;
            };

            const filas = [];
            const totals = {};

            (etiquetas || []).forEach((etiqueta: any) => {
                if (Number(etiqueta.idCentroCosto) === Number(idCentroCosto)) {
                    totals[etiqueta.nombreEtiqueta] = {
                        etiquetaId: Number(etiqueta.idEtiquetaGasto),
                        nombreEtiqueta: etiqueta.nombreEtiqueta,
                        pendiente: 0,
                        pagado: 0,
                        total: 0
                    };
                }
            });

            (movimientos || []).forEach((mov) => {
                const cc = extraerCentroCosto(mov);
                if (!coincideCentroCosto(cc.id)) {
                    return;
                }
                const etiquetaId = mov.etiquetaGasto || relaciones[Number(mov.idMovimiento)] || 0;
                if (!etiquetaId) {
                    return;
                }
                const montos = montosPorEstado(mov);
                if (montos.pendiente + montos.pagado <= 0) {
                    return;
                }
                filas.push({
                    idMovimiento: mov.idMovimiento,
                    etiquetaId: Number(etiquetaId),
                    nombreEtiqueta: nombreEtiquetaPorId(etiquetaId),
                    nombreCentroCosto: cc.nombre,
                    tipo: Number(mov.tipo),
                    tipoLabel: tipoLabelMovimiento(mov.tipo),
                    nombreTipoGasto: nombreTipoGastoMovimiento(mov),
                    nombreSubTipoGasto: nombreSubTipoGastoMovimiento(mov),
                    descripcion: mov.descripcion || '(Sin descripción)',
                    solicitante: usuariosMap[Number(mov.idSolicitador)] || (mov.idSolicitador ? 'Usuario ' + mov.idSolicitador : '—'),
                    fecha: mov.fechaCreacion,
                    pendiente: montos.pendiente,
                    pagado: montos.pagado,
                    total: montos.pendiente + montos.pagado
                });
            });

            (cajasChicas || []).forEach((caja) => {
                const cc = extraerCentroCosto(caja);
                if (!coincideCentroCosto(cc.id) || !caja.etiquetaGasto) {
                    return;
                }
                const tipoGastoCaja = caja.tipoGasto && (caja.tipoGasto.nombreTipoGasto || caja.tipoGasto.nombre);
                const subTipoCaja = caja.subTipoGasto && (caja.subTipoGasto.nombreSubTipoGasto || caja.subTipoGasto.nombreSubtipoGasto || caja.subTipoGasto.nombre);
                filas.push({
                    idMovimiento: caja.idCajaChica || null,
                    etiquetaId: Number(caja.etiquetaGasto),
                    nombreEtiqueta: nombreEtiquetaPorId(caja.etiquetaGasto),
                    nombreCentroCosto: cc.nombre,
                    tipo: 2,
                    tipoLabel: 'Caja Chica',
                    nombreTipoGasto: tipoGastoCaja || 'Caja Chica',
                    nombreSubTipoGasto: subTipoCaja || null,
                    descripcion: caja.descripcion || '(Sin descripción)',
                    solicitante: usuariosMap[Number(caja.idSolicitador)] || (caja.idSolicitador ? 'Usuario ' + caja.idSolicitador : '—'),
                    fecha: caja.fechaCreacion,
                    pendiente: 0,
                    pagado: Number(caja.monto || 0),
                    total: Number(caja.monto || 0)
                });
            });

            filas.forEach((fila) => {
                if (!totals[fila.nombreEtiqueta]) {
                    totals[fila.nombreEtiqueta] = {
                        etiquetaId: fila.etiquetaId,
                        nombreEtiqueta: fila.nombreEtiqueta,
                        pendiente: 0,
                        pagado: 0,
                        total: 0
                    };
                }
                totals[fila.nombreEtiqueta].pendiente += fila.pendiente;
                totals[fila.nombreEtiqueta].pagado += fila.pagado;
                totals[fila.nombreEtiqueta].total += fila.total;
            });

            Object.keys(totals).forEach((key) => {
                if (!(filas || []).some((fila) => fila.nombreEtiqueta === key)) {
                    filas.push({
                        etiquetaId: totals[key].etiquetaId,
                        nombreEtiqueta: totals[key].nombreEtiqueta,
                        nombreCentroCosto: 'Centro de Costo ' + idCentroCosto,
                        nombreTipoGasto: null,
                        tipoLabel: null,
                        descripcion: null,
                        solicitante: null,
                        fecha: null,
                        pendiente: 0,
                        pagado: 0,
                        total: 0
                    });
                }
            });

            return filas.sort((a, b) => {
                if (a.nombreEtiqueta !== b.nombreEtiqueta) {
                    return a.nombreEtiqueta.localeCompare(b.nombreEtiqueta);
                }
                return new Date(b.fecha).getTime() - new Date(a.fecha).getTime();
            });
        });
    }

    private getMovimientosPorCentroCosto(idCentroCosto: number): Observable<any[]> {
        return Observable.forkJoin(
            this.http.get(environment.nest + 'v1/viewCentroCosto/centroCosto/confirmados/' + idCentroCosto),
            this.http.get(environment.nest + 'v1/viewCentroCosto/centroCosto/pendientes/' + idCentroCosto),
            this.getCuentaCorrienteConfirmadosCache(),
            this.getCuentaCorrientePendientesCache()
        ).map(([confirmadosRes, pendientesRes, ccConfirmados, ccPendientes]: any[]) => {
            const base = [confirmadosRes, pendientesRes].reduce((movimientos, respuesta) => {
                const filas = respuesta.json() || [];
                return movimientos.concat(filas.map((fila: any) => ({
                    idMovimiento: fila.idMovimiento,
                    centroCosto: {
                        idCentroCosto: fila.idCentroCosto,
                        nombreCentroCosto: fila.nombreCentroCosto
                    },
                    tipo: fila.tipoOC,
                    tipoGasto: { nombreTipoGasto: fila.nombreTipoGasto },
                    subTipoGasto: { nombreSubTipoGasto: fila.nombreSubtipoGasto },
                    descripcion: fila.descripcion,
                    fechaCreacion: fila.fechaPago,
                    estadoPago: [{ estado: fila.estado, monto: fila.monto }]
                })));
            }, []);

            const normalizar = (v: any): string => String(v || '').trim().replace(/\s+/g, ' ').toUpperCase();
            const primerNumero = (...valores: any[]): number => {
                for (let i = 0; i < valores.length; i++) {
                    const n = Number(valores[i]);
                    if (valores[i] !== null && valores[i] !== undefined && valores[i] !== '' && !isNaN(n)) {
                        return n;
                    }
                }
                return 0;
            };

            const nombreCentroCosto = base.length ? normalizar(base[0].centroCosto.nombreCentroCosto) : null;

            const esDelCentro = (fila: any): boolean => {
                const idFila = fila.idCentroCosto !== undefined && fila.idCentroCosto !== null
                    ? fila.idCentroCosto
                    : (fila.centroCosto && typeof fila.centroCosto === 'object' ? fila.centroCosto.idCentroCosto : undefined);
                if (idFila !== undefined && idFila !== null && idFila !== '') {
                    return Number(idFila) === Number(idCentroCosto);
                }
                const nombreFila = fila.nombreCentroCosto || (fila.subCentro && fila.subCentro.nombre);
                return !!nombreCentroCosto && normalizar(nombreFila) === nombreCentroCosto;
            };

            // Ingresos / contratos: tipoOC 3 o 5, o cualquier abono (ingresoEgreso 2), pendiente o ya cobrado.
            const esIngreso = (fila: any): boolean =>
                Number(fila.tipoOC) === 5 || Number(fila.tipoOC) === 3 || Number(fila.ingresoEgreso) === 2;

            const contratos = (ccConfirmados || []).concat(ccPendientes || [])
                .filter((fila: any) => fila && esIngreso(fila) && esDelCentro(fila))
                .map((fila: any) => ({
                    idMovimiento: fila.idMovimiento,
                    etiquetaGasto: fila.etiquetaGasto || null,
                    centroCosto: {
                        idCentroCosto: idCentroCosto,
                        nombreCentroCosto: fila.nombreCentroCosto
                    },
                    tipo: Number(fila.tipoOC) === 5 ? 5 : 3,
                    tipoGasto: { nombreTipoGasto: fila.nombreTipoGasto },
                    subTipoGasto: { nombreSubTipoGasto: fila.nombreSubTipoGasto || fila.nombreSubtipoGasto },
                    descripcion: fila.descripcion,
                    fechaCreacion: fila.fechaPago || fila.fecha,
                    estadoPago: [{
                        estado: fila.estado !== undefined && fila.estado !== null ? fila.estado : fila.estadoPago,
                        // En cuenta corriente el monto puede venir como "costo"
                        monto: Math.abs(primerNumero(fila.monto, fila.costo, fila.montoPago))
                    }]
                }));

            // Evita contar dos veces el mismo estado de pago si viene en base y en cuenta corriente.
            const claveMov = (m: any): string => [
                m.idMovimiento,
                m.fechaCreacion ? String(m.fechaCreacion).substring(0, 10) : '',
                m.estadoPago && m.estadoPago[0] ? Math.round(Number(m.estadoPago[0].monto || 0)) : 0
            ].join('|');
            const vistos = {};
            base.forEach((m: any) => { vistos[claveMov(m)] = true; });
            const contratosNuevos = contratos.filter((m: any) => {
                const k = claveMov(m);
                if (vistos[k]) {
                    return false;
                }
                vistos[k] = true;
                return true;
            });

            // DEBUG temporal: ingresos encontrados para este centro (borrar cuando cuadre)
            console.log('[Etiquetas] ingresos centro', idCentroCosto, contratosNuevos.map((m: any) => ({
                idMovimiento: m.idMovimiento,
                descripcion: m.descripcion,
                fecha: m.fechaCreacion,
                monto: m.estadoPago[0].monto,
                estado: m.estadoPago[0].estado
            })));

            return base.concat(contratosNuevos);
        });
    }

    private getCuentaCorrienteConfirmadosCache(): Observable<any[]> {
        return this.cache<any[]>('ccConfirmados', () => this.cuentaCorrienteService.getCuentaCorrienteConfirmados());
    }

    private getCuentaCorrientePendientesCache(): Observable<any[]> {
        return this.cache<any[]>('ccPendientes', () => this.cuentaCorrienteService.getCuentaCorrientePendientes());
    }

    /** allRelationShip (~16 MB): el más pesado, se baja una vez y se comparte. */
    private getMovimientos(): Observable<any[]> {
        return this.cache<any[]>('movimientos', () => this.http
            .get(environment.nest + 'v1/movimiento/allRelationShip')
            .map((res: Response) => res.json() || []));
    }

    private getCajasChicas(): Observable<any[]> {
        return this.cache<any[]>('cajasChicas', () => this.http
            .get(environment.node + 'CajaChica')
            .map((res: Response) => res.json() || []));
    }

    private getUsuarios(): Observable<any[]> {
        return this.cache<any[]>('usuarios', () => this.usuarioService.getVis_UsuarioPersona(), TTL_USUARIOS_MS);
    }

    getDesglosePorEtiquetaPorCentroCosto(idCentroCosto?: number): Observable<any[]> {
        return this.getDetalleEtiquetas(idCentroCosto).map((filas) => {
            const totals = {};
            (filas || []).forEach((fila) => {
                const key = fila.nombreEtiqueta;
                if (!totals[key]) {
                    totals[key] = {
                        etiquetaId: fila.etiquetaId,
                        nombreEtiqueta: fila.nombreEtiqueta,
                        pendiente: 0,
                        pagado: 0,
                        total: 0
                    };
                }
                totals[key].pendiente += Number(fila.pendiente || 0);
                totals[key].pagado += Number(fila.pagado || 0);
                totals[key].total += Number(fila.total || 0);
            });
            return Object.keys(totals)
                .map((k) => totals[k])
                .sort((a, b) => a.nombreEtiqueta.localeCompare(b.nombreEtiqueta));
        });
    }

    private getFirebaseDb(): any {
        if (!firebase.apps.length && environment.firebaseConfig) {
            firebase.initializeApp(environment.firebaseConfig);
        }
        return firebase.firestore();
    }
}
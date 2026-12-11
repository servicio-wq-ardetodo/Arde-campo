// ============================================================
// ARDE · Sistema de Registro Técnico
// Módulo técnico de la API de ARDE Campo — v4.0 (oct-2026)
// (Antes era el formulario técnico; el doGet ahora vive en Api.gs)
// Módulos: Mantenimiento · Instalación · Incidencias · Salida de almacén
//          Retiro · Cambio · Traslado
// Sheet: SISTEMA_AROMATIZACION_ACTUALIZADO (4)
// ============================================================
 
// ── CONFIGURACIÓN GLOBAL ─────────────────────────────────────
const CONFIG = {
  SPREADSHEET_ID: '1lflbeQUpPy7r3P4odcbmjQA6_n3usO_ZJSmcLrjolqk',
  PHOTOS_FOLDER_NAME: 'Fotos_Registro_Tecnico',
 
  // Nombres exactos de las hojas en el Google Sheet
  SHEETS: {
    REF_CLIENTES:   'REF_Clientes',
    REF_FRAGANCIAS: 'REF_Fragancias',
    REGISTRO_CAMPO: 'REGISTRO_Campo',
    INCIDENCIAS:    'INCIDENCIAS',
    INSTALACION:    'SOLICITUD_INSTALACION',
    RETIRO:         'SOLICITUD_RETIRO',
    CAMBIO:         'SOLICITUD_CAMBIO',
    TRASLADO:       'Solicitud_Traslado',
    HIST_RETIROS:   'Historial de Retiros',
    SALIDA:         'SALIDA_Almacen',
  },
};
 
// ── Columnas de REF_Clientes (encabezados fila 3, datos desde fila 4) ──
// B ID_EQUIPO · C ID_CLIENTE · D NOMBRE CLIENTE · E DIRECCIÓN · F DISTRITO/CIUDAD ·
// G MODELO · H TIPO ESPACIO · I M² · J FRAGANCIA · K PRECIO MENSUAL · L DESCUENTO % ·
// M INDUSTRIA · N CONSUMO PROY. · O ESTADO · P ÚLT. MANTENIM. (fórmula) ·
// Q PRÓX. MANTENIM. · R DISTRITO_NORM · S CONSUMO TEÓRICO · T TIPO_CONTRATO ·
// U FECHA DE RETIRO · V ÚLT. VISITA REGISTRADA (fórmula) ·
// W TIMESTAMP_INSTALACION · X TECNICO · Y URL_FOTO_EQUIPO · Z URL_FOTO_FRASCO ·
// AA OBSERVACIONES_INSTALACION · AB..AF detalle de retiro (solo en Historial)
var RC = {
  ID: 2, CLIENTE: 4, DIRECCION: 5, DISTRITO: 6, MODELO: 7, FRAGANCIA: 10,
  PRECIO: 11, ESTADO: 15, ULT_MANT: 16, PROX_MANT: 17, DIST_NORM: 18,
  TIPO_CONTRATO: 20, FECHA_RETIRO: 21, ULT_VISITA: 22,
  PRIMERA_COL: 2, ULTIMA_COL: 32, // B..AF
  FILA_DATOS: 4,
};
 
// ============================================================
// UTILIDADES GENERALES
// ============================================================
 
function getSpreadsheet() {
  return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
}
 
/**
 * Obtiene (o crea) una hoja por nombre dentro del Spreadsheet.
 */
function getOrCreateSheet(ss, sheetName) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    Logger.log('Hoja creada: ' + sheetName);
  }
  return sheet;
}
 
/**
 * Obtiene (o crea) la carpeta de fotos dentro de Proyecto Josef.
 */
function getPhotosFolder() {
  const parentFolders = DriveApp.getFoldersByName('Proyecto Josef');
  if (!parentFolders.hasNext()) {
    throw new Error('No se encontró la carpeta "Proyecto Josef" en Drive.');
  }
  const parentFolder = parentFolders.next();
  const subFolders = parentFolder.getFoldersByName(CONFIG.PHOTOS_FOLDER_NAME);
  if (subFolders.hasNext()) {
    return subFolders.next();
  }
  const newFolder = parentFolder.createFolder(CONFIG.PHOTOS_FOLDER_NAME);
  Logger.log('Carpeta de fotos creada: ' + CONFIG.PHOTOS_FOLDER_NAME);
  return newFolder;
}
 
/**
 * Guarda un archivo base64 en Drive y devuelve la URL pública.
 */
/**
 * Fotos adicionales (data.fotosExtra = [{b64, mime, nombre}]): las guarda con el mismo
 * guardador que la foto principal y devuelve todos los links, uno por línea
 * (la principal primero). Máximo 10 adicionales por registro.
 */
function linksFotos_(urlPrincipal, extras, prefijo, guardar) {
  guardar = guardar || function(b64, mime, nombre){ return savePhotoToDrive(b64, mime, nombre); };
  var urls = [];
  if (urlPrincipal && /^https?:/.test(urlPrincipal)) urls.push(urlPrincipal);
  (extras || []).slice(0, 10).forEach(function(x, i){
    if (!x || !x.b64) return;
    try {
      var u = guardar(x.b64, x.mime || 'image/jpeg', prefijo + '_' + (i + 2) + '.jpg');
      if (/^https?:/.test(u)) urls.push(u);
    } catch (e) { Logger.log('Foto adicional: ' + e); }
  });
  if (!urls.length) return urlPrincipal || '';
  return urls.join('\n');
}

function savePhotoToDrive(base64Data, mimeType, fileName) {
  try {
    const folder = getPhotosFolder();
    const decoded = Utilities.base64Decode(base64Data);
    const blob = Utilities.newBlob(decoded, mimeType, fileName);
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getUrl();
  } catch (e) {
    Logger.log('Error guardando foto: ' + e.toString());
    return 'Error al guardar foto';
  }
}
 
/**
 * Formatea fecha/hora actual en Lima (UTC-5).
 */
function getNowLima() {
  return Utilities.formatDate(ahora_(), 'America/Lima', 'dd/MM/yyyy HH:mm:ss');
}
 
function sello_() {
  return Utilities.formatDate(ahora_(), 'America/Lima', 'yyyyMMdd_HHmmss');
}
 
/**
 * Busca la fila de un ID_EQUIPO en REF_Clientes (columna B). Devuelve -1 si no está.
 */
function filaEquipoEnRef_(sheet, idEquipo) {
  var lastRow = sheet.getLastRow();
  if (lastRow < RC.FILA_DATOS) return -1;
  var ids = sheet.getRange(RC.FILA_DATOS, RC.ID, lastRow - RC.FILA_DATOS + 1, 1).getValues();
  var buscado = String(idEquipo || '').trim();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === buscado) return i + RC.FILA_DATOS;
  }
  return -1;
}
 
/**
 * Primera fila libre de una hoja según una columna (ignora filas vacías al final
 * que tengan solo formato o validaciones).
 */
function primeraFilaLibre_(sheet, columna, filaInicio) {
  var lastRow = sheet.getLastRow();
  if (lastRow < filaInicio) return filaInicio;
  var vals = sheet.getRange(filaInicio, columna, lastRow - filaInicio + 1, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (vals[i][0] !== '' && vals[i][0] !== null) return filaInicio + i + 1;
  }
  return filaInicio;
}
 
/**
 * Localiza la fila de una solicitud al momento de grabar. Las hojas se ordenan
 * y filtran a mano, así que el número de fila que se cargó en el formulario
 * puede haber cambiado: se confirma por TICKET + un dato clave, y si no coincide
 * se busca en toda la hoja.
 * @param colTicket   columna (1-based) del ticket
 * @param colClave    columna (1-based) del dato clave (ID_EQUIPO o CLIENTE)
 * @param colEstado   columna (1-based) del estado que debe decir "programado"
 */
function ubicarSolicitud_(sheet, filaSugerida, ticket, colTicket, clave, colClave, colEstado) {
  var lastRow = sheet.getLastRow();
  var ancho = Math.max(colTicket, colClave, colEstado);
  function coincide(fila) {
    if (fila < 2 || fila > lastRow) return false;
    var r = sheet.getRange(fila, 1, 1, ancho).getValues()[0];
    return String(r[colTicket - 1]).trim() === String(ticket).trim()
        && String(r[colClave - 1]).trim() === String(clave).trim()
        && String(r[colEstado - 1]).trim().toLowerCase() === 'programado';
  }
  if (coincide(Number(filaSugerida))) return Number(filaSugerida);
  if (lastRow < 2) return -1;
  var datos = sheet.getRange(2, 1, lastRow - 1, ancho).getValues();
  for (var i = 0; i < datos.length; i++) {
    var r = datos[i];
    if (String(r[colTicket - 1]).trim() === String(ticket).trim()
        && String(r[colClave - 1]).trim() === String(clave).trim()
        && String(r[colEstado - 1]).trim().toLowerCase() === 'programado') {
      return i + 2;
    }
  }
  return -1;
}
 
/**
 * Escribe un encabezado en la fila 1 solo si la celda está vacía.
 */
function asegurarEncabezado_(sheet, columna, texto) {
  var celda = sheet.getRange(1, columna);
  if (!celda.getValue()) celda.setValue(texto).setFontWeight('bold');
}
 
/**
 * DISTRITO_NORM (columna R): parte antes de la coma, en mayúsculas y sin tildes
 * (se conserva la Ñ), con los alias que ya se usan en la hoja.
 */
function normalizarDistrito_(distrito) {
  var s = String(distrito || '').replace(/\u00a0/g, ' ').split(',')[0].trim().toUpperCase();
  if (!s || s === 'OTRO') return '';
  s = s.replace(/[ÁÀÄ]/g, 'A').replace(/[ÉÈË]/g, 'E').replace(/[ÍÌÏ]/g, 'I')
       .replace(/[ÓÒÖ]/g, 'O').replace(/[ÚÙÜ]/g, 'U');
  var alias = {
    'S.J.L.': 'SAN JUAN DE LURIGANCHO', 'SJL': 'SAN JUAN DE LURIGANCHO',
    'S.J.M.': 'SAN JUAN DE MIRAFLORES', 'SJM': 'SAN JUAN DE MIRAFLORES',
    'VES': 'VILLA EL SALVADOR',
    'CERCADO': 'CERCADO DE LIMA', 'CECADO': 'CERCADO DE LIMA',
  };
  return alias[s] || s;
}
 
/**
 * Fórmula de ÚLT. MANTENIM. (P) y ÚLT. VISITA REGISTRADA (V) para una fila de
 * REF_Clientes. Lee la última FECHA VISITA de REGISTRO_Campo para ese ID.
 * Rango abierto (B7:B / D7:D) para que no se corte al pasar la fila 2000.
 */
function formulaUltimaVisita_(fila) {
  var b = '$B' + fila;
  var mx = 'MAXIFS(REGISTRO_Campo!$B$7:$B,REGISTRO_Campo!$D$7:$D,' + b + ')';
  return '=IF(' + b + '="","",IF(' + mx + '=0,"",INT(' + mx + ')))';
}

// ── Columnas CALCULADAS de REF_Clientes: la app NUNCA les escribe un valor ──
// P ÚLT. MANTENIM. · Q PRÓX. MANTENIM. (= P + días de R2) · S CONSUMO TEÓRICO · V ÚLT. VISITA
// En una fila nueva se COPIAN las fórmulas de una fila sana de la misma hoja
// (así quedan idénticas a las del libro, con sus mismos rangos y separadores).
var RC_FORMULAS = [16, 17, 19, 22]; // P, Q, S, V
RC.CONSUMO_TEO = 19;

// Fórmulas de respaldo, solo si en toda la hoja no hubiera una fila sana para copiar
function formulaRespaldoRef_(col, fila) {
  if (col === 16 || col === 22) return formulaUltimaVisita_(fila);
  if (col === 17) return '=IF($P' + fila + '="","",$P' + fila + '+$R$2)';
  if (col === 19) return '=IF($G' + fila + '="","",IFERROR(INDEX(REF_Equipos!$I$4:$I,MATCH(TRIM($G' + fila + '),REF_Equipos!$B$4:$B,0)),""))';
  return '';
}

// Primera fila de datos que tiene fórmula en P, Q, S y V (la "fila modelo")
function filaModeloRef_(sheet, evitar) {
  var last = sheet.getLastRow();
  if (last < RC.FILA_DATOS) return -1;
  var n = last - RC.FILA_DATOS + 1;
  var f = sheet.getRange(RC.FILA_DATOS, 16, n, 7).getFormulas(); // P..V
  var sana = function(i){ return f[i][0] && f[i][1] && f[i][3] && f[i][6]; };
  // 1° la fila sana más cercana HACIA ARRIBA de la fila destino (la "fila de arriba")
  var desde = evitar > 0 ? Math.min(evitar - RC.FILA_DATOS - 1, n - 1) : n - 1;
  for (var i = desde; i >= 0; i--) if (RC.FILA_DATOS + i !== evitar && sana(i)) return RC.FILA_DATOS + i;
  // 2° cualquier fila sana
  for (var j = 0; j < n; j++) if (RC.FILA_DATOS + j !== evitar && sana(j)) return RC.FILA_DATOS + j;
  return -1;
}

// Pone (o repone) las fórmulas P, Q, S, V en una fila, copiándolas de la fila modelo
function ponerFormulasRef_(sheet, fila, modelo) {
  if (modelo === undefined) modelo = filaModeloRef_(sheet, fila);
  RC_FORMULAS.forEach(function(col){
    var destino = sheet.getRange(fila, col);
    if (modelo > 0) sheet.getRange(modelo, col).copyTo(destino, SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    else destino.setFormula(formulaRespaldoRef_(col, fila));
  });
}

// Si a una fila le borraron o pisaron alguna fórmula calculada, la repone (no toca nada más)
function revisarFormulasFilaRef_(sheet, fila) {
  var f = sheet.getRange(fila, 16, 1, 7).getFormulas()[0];
  if (f[0] && f[1] && f[3] && f[6]) return false;
  ponerFormulasRef_(sheet, fila);
  return true;
}
 
/**
 * Mueve un equipo de REF_Clientes a "Historial de Retiros":
 *  1. Copia la fila completa B..AF como valores fijos.
 *  2. ID con prefijo RET- · ESTADO = Retirado · FECHA DE RETIRO = fechaRetiro.
 *  3. Completa el detalle del retiro en AB..AF (fecha, técnico, motivo, obs., foto).
 *  4. Pega la fila al final del historial y recién entonces la borra de REF_Clientes.
 * Devuelve true si movió el equipo, false si no lo encontró en REF_Clientes.
 * (Misma lógica que retirarDemo del formulario comercial.)
 */
function moverEquipoAHistorial_(ss, idEquipo, fechaRetiro, detalle) {
  var ref = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
  var hist = ss.getSheetByName(CONFIG.SHEETS.HIST_RETIROS);
  if (!ref) throw new Error('No se encontró la hoja ' + CONFIG.SHEETS.REF_CLIENTES);
  if (!hist) throw new Error('No se encontró la hoja ' + CONFIG.SHEETS.HIST_RETIROS);
 
  var fila = filaEquipoEnRef_(ref, idEquipo);
  if (fila === -1) return false;
 
  var ancho = RC.ULTIMA_COL - RC.PRIMERA_COL + 1; // 31 columnas: B..AF
  var v = ref.getRange(fila, RC.PRIMERA_COL, 1, ancho).getValues()[0];
  var c = function(col) { return col - RC.PRIMERA_COL; }; // columna de hoja → índice del arreglo
 
  v[c(RC.ID)]           = 'RET-' + String(idEquipo).trim();
  v[c(RC.ESTADO)]       = 'Retirado';
  v[c(RC.FECHA_RETIRO)] = fechaRetiro;
  v[c(28)] = fechaRetiro;                       // AB FECHA_RETIRO
  v[c(29)] = detalle.tecnico || '';             // AC TECNICO_RETIRO
  v[c(30)] = detalle.motivo || '';              // AD MOTIVO_RETIRO
  v[c(31)] = detalle.observaciones || '';       // AE OBSERVACIONES_RETIRO
  v[c(32)] = detalle.urlFoto || '';             // AF URL_FOTO_RETIRO
 
  var destino = primeraFilaLibre_(hist, RC.ID, RC.FILA_DATOS);
  hist.getRange(destino, RC.PRIMERA_COL, 1, ancho).setValues([v]);
  SpreadsheetApp.flush();
 
  ref.deleteRow(fila);
  return true;
}
 
// ============================================================
// MÓDULO 1 — MANTENIMIENTO
// Escribe en hoja: REGISTRO_Campo
// ============================================================
 
// ============================================================
// REGISTRO_Campo · escritura por NOMBRE de encabezado
// Estructura (no se cambia): fila 5 grupos, fila 6 encabezados, datos desde la 7.
// Columna A vacía. La app escribe SOLO estas columnas (buscadas por su encabezado):
//   FECHA VISITA · TÉCNICO · ID EQUIPO · CLIENTE · LOCAL · MODELO EQUIPO · TIPO ESPACIO ·
//   Distrito · NIVEL AL LLEGAR (ml) · RECARGA AGREGADA (ml) · NIVEL AL SALIR (ml) ·
//   DÍAS DESDE ÚLTIMA VISITA · Fragancia · M² APROX (solo número) ·
//   SI (cambió fragancia) · No (no cambió) · Nueva fragancia · OBSERVACIONES · LINK FOTO
// NUNCA escribe en ¿CONSUMIÓ EN EL PERÍODO? ni en ninguna celda que ya tenga fórmula:
// esas fórmulas se copian de la fila de arriba.
// ============================================================
var RCAMPO = { FILA_ENCABEZADO: 6, FILA_DATOS: 7 };
var RCAMPO_COLUMNAS = {
  fecha: 'FECHA VISITA', tecnico: 'TECNICO', id: 'ID EQUIPO', cliente: 'CLIENTE LOCAL', modelo: 'MODELO EQUIPO',
  espacio: 'TIPO ESPACIO', distrito: 'DISTRITO', llegada: 'NIVEL AL LLEGAR ML', recarga: 'RECARGA AGREGADA ML',
  salida: 'NIVEL AL SALIR ML', dias: 'DIAS DESDE ULTIMA VISITA', fragancia: 'FRAGANCIA', consumio: 'CONSUMIO EN EL PERIODO',
  m2: 'M2 APROX', si: 'SI', no: 'NO', nueva: 'NUEVA FRAGANCIA', obs: 'OBSERVACIONES', foto: 'LINK FOTO',
};
var RCAMPO_OBLIGATORIAS = ['fecha', 'tecnico', 'id', 'llegada', 'recarga', 'salida', 'fragancia', 'si', 'no', 'nueva', 'obs', 'foto'];

function normEnc_(s) {
  return String(s == null ? '' : s).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/²/g, '2').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// { clave: número de columna } leyendo la fila 6. Falla si falta una columna obligatoria.
function mapaRegistroCampo_(sheet) {
  var cab = sheet.getRange(RCAMPO.FILA_ENCABEZADO, 1, 1, sheet.getLastColumn()).getValues()[0].map(normEnc_);
  var m = {};
  Object.keys(RCAMPO_COLUMNAS).forEach(function(k){
    var i = cab.indexOf(RCAMPO_COLUMNAS[k]);
    if (i !== -1) m[k] = i + 1;
  });
  var faltan = RCAMPO_OBLIGATORIAS.filter(function(k){ return !m[k]; });
  if (faltan.length) throw new Error('REGISTRO_Campo: no encontré los encabezados ' + faltan.map(function(k){ return '"' + RCAMPO_COLUMNAS[k] + '"'; }).join(', ') + ' en la fila 6');
  return m;
}

// Solo el código del modelo: "A320 - Principal" / "A320 | Principal" → "A320"
function soloModelo_(m) {
  return String(m || '').split(/\s*[-|·]\s+|\s+[-|·]\s*/)[0].trim();
}

function numeroCampo_(v, nombre) {
  if (v === '' || v === null || v === undefined) throw new Error(nombre + ' es obligatorio');
  var n = Number(String(v).replace(',', '.'));
  if (!isFinite(n) || n < 0) throw new Error(nombre + ' debe ser un número');
  return n;
}

// Última fila con ID EQUIPO (no getLastRow: puede haber fórmulas arrastradas hacia abajo)
function ultimaFilaConId_(sheet, colId) {
  var last = sheet.getLastRow();
  if (last < RCAMPO.FILA_DATOS) return RCAMPO.FILA_ENCABEZADO;
  var ids = sheet.getRange(RCAMPO.FILA_DATOS, colId, last - RCAMPO.FILA_DATOS + 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]).trim() !== '') return RCAMPO.FILA_DATOS + i;
  return RCAMPO.FILA_ENCABEZADO;
}

// ¿Ya hay una visita del mismo equipo, mismo día y mismo técnico?
function visitaDuplicada_(sheet, m, id, fecha, tecnico) {
  var last = ultimaFilaConId_(sheet, m.id);
  if (last < RCAMPO.FILA_DATOS) return -1;
  var desde = Math.max(RCAMPO.FILA_DATOS, last - 1500);
  var n = last - desde + 1;
  var dia = Utilities.formatDate(fecha, 'America/Lima', 'yyyy-MM-dd');
  var F = sheet.getRange(desde, m.fecha, n, 1).getValues(), C = sheet.getRange(desde, m.tecnico, n, 1).getValues(), D = sheet.getRange(desde, m.id, n, 1).getValues();
  var t = normEnc_(tecnico), e = String(id).trim().toUpperCase();
  for (var i = n - 1; i >= 0; i--) {
    if (String(D[i][0]).trim().toUpperCase() !== e) continue;
    if (normEnc_(C[i][0]) !== t) continue;
    var f = F[i][0];
    if (esFecha_(f) && Utilities.formatDate(f, 'America/Lima', 'yyyy-MM-dd') === dia) return desde + i;
  }
  return -1;
}

/**
 * Registra una visita en REGISTRO_Campo y aplica en REF_Clientes los cambios
 * propios de un mantenimiento (fragancia nueva). La usan Mantenimiento,
 * Instalación e Incidencias (cuando la visita también cuenta como mantenimiento).
 * Devuelve el número de fila escrita. Lanza un error con mensaje claro si algo no cumple.
 */
function registrarVisitaCampo_(ss, data, urlFoto) {
  var sheet = ss.getSheetByName(CONFIG.SHEETS.REGISTRO_CAMPO);
  if (!sheet) throw new Error('No se encontró la hoja: ' + CONFIG.SHEETS.REGISTRO_CAMPO);
  var m = mapaRegistroCampo_(sheet);

  // ── Validaciones ──
  var tecnico = String(data.tecnico || '').trim();
  var id = String(data.idEquipo || '').trim().toUpperCase();
  if (!tecnico) throw new Error('Falta el técnico');
  if (!/^EQP-\d+$/.test(id)) throw new Error('ID de equipo inválido: "' + id + '" (formato EQP-XXX)');
  var llegada = numeroCampo_(data.nivelLlegada, 'Nivel al llegar');
  var recarga = numeroCampo_(data.recarga, 'Recarga');
  if (!urlFoto) throw new Error('Falta la foto de la visita');
  var fecha = ahora_();
  var cambio = data.cambioFragancia === 'Sí' && data.nuevaFragancia;

  // ── No duplicar: mismo equipo + mismo día + mismo técnico ──
  var dup = visitaDuplicada_(sheet, m, id, fecha, tecnico);
  if (dup !== -1) {
    var e = new Error('Ya existe una visita de ' + id + ' hoy registrada por ' + tecnico + ' (fila ' + dup + ' de REGISTRO_Campo). No se creó otra.');
    e.duplicada = true;
    throw e;
  }

  // ── Fila nueva: después de la última fila con ID ──
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var fila = ultimaFilaConId_(sheet, m.id) + 1;
    if (fila > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 10);
    var ancho = sheet.getLastColumn();
    var formulasFila = sheet.getRange(fila, 1, 1, ancho).getFormulas()[0];
    var arriba = fila - 1 >= RCAMPO.FILA_DATOS ? sheet.getRange(fila - 1, 1, 1, ancho).getFormulas()[0] : [];

    var valores = {
      fecha: fecha,
      tecnico: tecnico,
      id: id,
      cliente: data.cliente || '',
      modelo: soloModelo_(data.modelo),
      espacio: data.tipoEspacio || '',
      distrito: data.distrito || '',
      llegada: llegada,
      recarga: recarga,
      salida: llegada + recarga,
      dias: (data.diasUltVisita === '' || data.diasUltVisita == null || !isFinite(Number(data.diasUltVisita))) ? '' : Number(data.diasUltVisita),
      fragancia: data.fragancia || '',
      m2: (data.m2 !== '' && data.m2 != null && isFinite(Number(data.m2)) && Number(data.m2) > 0) ? Number(data.m2) : '',
      si: cambio ? 'SI' : '',
      no: cambio ? '' : 'No',
      nueva: cambio ? data.nuevaFragancia : '',
      obs: data.observaciones || '',
      foto: urlFoto,
    };
    Object.keys(valores).forEach(function(k){
      var col = m[k];
      if (!col) return;                                   // columna opcional que no existe
      if (formulasFila[col - 1]) return;                  // la celda ya tiene fórmula → se respeta
      if (k === 'm2' && valores[k] === '') return;        // M²: solo si hay un número
      sheet.getRange(fila, col).setValue(valores[k]);
    });
    // ¿CONSUMIÓ EN EL PERÍODO? y cualquier otra columna calculada que la fila de arriba tenga
    // y que la app no escribió: se copia la fórmula de arriba (ajusta el número de fila)
    var escritas = {};
    Object.keys(valores).forEach(function(k){ if (m[k]) escritas[m[k]] = true; });
    for (var c = 1; c <= ancho; c++) {
      if (escritas[c] || formulasFila[c - 1] || !arriba[c - 1]) continue;
      sheet.getRange(fila - 1, c).copyTo(sheet.getRange(fila, c), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    }
    if (m.consumio && !formulasFila[m.consumio - 1] && !arriba[m.consumio - 1]) {
      // Sin fila de arriba con fórmula: fórmula estándar de la hoja
      var r = fila;
      sheet.getRange(fila, m.consumio).setFormula('=IF($D' + r + '="","",IF(AND($I' + r + '="",$K' + r + '=""),"Sin dato",IF($I' + r + '=0,"Sí",IF($K' + r + '=$I' + r + ',"No","Sí"))))');
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  if (cambio && data.idEquipo) actualizarFraganciaEnRefClientes(ss, id, data.nuevaFragancia);
  actualizarProximoMantenimiento(ss, id);
  return fila;
}

/**
 * PRUEBA (▶ probarRegistroCampo desde el editor): escribe una visita de prueba con el
 * mismo código que usa la app, muestra en el registro qué quedó en cada columna y
 * BORRA la fila al final. No toca nada más.
 */
function probarRegistroCampo() {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(CONFIG.SHEETS.REGISTRO_CAMPO);
  var m = mapaRegistroCampo_(sheet);
  var fila = registrarVisitaCampo_(ss, {
    tecnico: 'PRUEBA APP', idEquipo: 'EQP-999', cliente: 'PRUEBA · NO USAR', modelo: 'A320 - Principal',
    tipoEspacio: 'Principal', distrito: 'Miraflores, Lima', nivelLlegada: 100, recarga: 200, diasUltVisita: 30,
    fragancia: 'Fragancia de prueba', cambioFragancia: 'No', observaciones: 'Fila de prueba de la app (se borra sola)',
  }, 'https://drive.google.com/prueba');
  var ancho = sheet.getLastColumn();
  var cab = sheet.getRange(RCAMPO.FILA_ENCABEZADO, 1, 1, ancho).getValues()[0];
  var val = sheet.getRange(fila, 1, 1, ancho).getDisplayValues()[0];
  var frm = sheet.getRange(fila, 1, 1, ancho).getFormulas()[0];
  var out = ['Fila de prueba: ' + fila];
  for (var c = 0; c < ancho; c++) {
    if (!cab[c] && !val[c]) continue;
    out.push(String.fromCharCode(65 + (c < 26 ? c : 0)) + (c >= 26 ? '+' : '') + ' ' + (cab[c] || '(sin encabezado)') + ' = ' + (val[c] || '—') + (frm[c] ? '   [fórmula]' : ''));
  }
  var ok = val[m.obs - 1] && val[m.foto - 1] === 'https://drive.google.com/prueba' && !val[m.si - 1] && val[m.no - 1] === 'No' &&
    val[m.modelo - 1] === 'A320' && (!m.consumio || frm[m.consumio - 1]);
  out.push(ok ? '✅ TODO OK: observación en OBSERVACIONES, link en LINK FOTO, SI vacío / No="No", modelo sin sufijo, ¿CONSUMIÓ? con fórmula.'
              : '❌ Revisar: algo no quedó donde debía (ver arriba).');
  sheet.deleteRow(fila);
  out.push('Fila de prueba borrada.');
  Logger.log(out.join('\n'));
  return out.join('\n');
}

/**
 * Llamado desde el cliente (HTML) al enviar el formulario de mantenimiento.
 */
function registrarMantenimiento(data) {
  try {
    var ss = getSpreadsheet();
    var urlFoto = '';
    if (data.fotoBase64 && data.fotoMime && data.fotoNombre) {
      urlFoto = savePhotoToDrive(data.fotoBase64, data.fotoMime, 'MANT_' + data.idEquipo + '_' + sello_() + '_' + data.fotoNombre);
    }
    if (urlFoto) urlFoto = linksFotos_(urlFoto, data.fotosExtra, 'MANT_' + data.idEquipo + '_' + sello_());
    registrarVisitaCampo_(ss, data, urlFoto);
    return { ok: true, mensaje: 'Mantenimiento registrado correctamente.' };
  } catch (e) {
    Logger.log('Error en registrarMantenimiento: ' + e.toString());
    // Duplicado o dato inválido: se rechaza con el motivo (no se reintenta)
    if (e.duplicada || /obligatorio|inválido|Falta|debe ser/.test(e.message)) return { ok: false, mensaje: e.message };
    return { ok: false, mensaje: 'Error: ' + e.toString() };
  }
}
 
/**
 * PRÓX. MANTENIM. (Q), ÚLT. MANTENIM. (P) y ÚLT. VISITA (V) son FÓRMULAS:
 * se recalculan solas con la visita que se acaba de agregar a REGISTRO_Campo
 * (Q = P + los días de la celda R2). La app NO les escribe fechas.
 * Solo si a esa fila le pisaron una fórmula, se repone copiándola de una fila sana.
 */
function actualizarProximoMantenimiento(ss, idEquipo) {
  var sheet = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
  if (!sheet) return;
  var fila = filaEquipoEnRef_(sheet, idEquipo);
  if (fila === -1) return;
  revisarFormulasFilaRef_(sheet, fila);
}

/**
 * Actualiza la fragancia (columna J) en REF_Clientes cuando hay cambio.
 */
function actualizarFraganciaEnRefClientes(ss, idEquipo, nuevaFragancia) {
  var sheet = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
  if (!sheet) return;
  var fila = filaEquipoEnRef_(sheet, idEquipo);
  if (fila === -1) return;
  sheet.getRange(fila, RC.FRAGANCIA).setValue(nuevaFragancia);
}
 
// ============================================================
// MÓDULO 2 — INSTALACIÓN
// Lee SOLICITUD_INSTALACION y escribe fila nueva en REF_Clientes
// ============================================================
 
/**
 * Solicitudes de instalación con Estado (T) = "Programado".
 * A Ticket · B FECHA_HORA · C SOLICITANTE · D CLIENTE · E Contacto · F TELEFONO ·
 * G DIRECCION · H DISTRITO · I INDUSTRIA · J MODELO_SOLICITADO · K TIPO_SERVICIO ·
 * L M2 · M FRAGANCIA_PREFERIDA · N PRECIO_ACORDADO · O HORARIO · P OBSERVACIONES ·
 * Q Fotos · R TÉCNICO ASIGNADO · S Fecha Programado · T Estado · U FECHA_HORA EJECUTADO
 */
function getSolicitudesProgramadas() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEETS.INSTALACION);
    if (!sheet) return [];
 
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
 
    var values = sheet.getRange(2, 1, lastRow - 1, 28).getValues(); // A..AB
    var out = [];
 
    for (var i = 0; i < values.length; i++) {
      var r = values[i];
      var estado = String(r[19] || '').trim().toLowerCase(); // T = Estado
      if (estado !== 'programado') continue;
      // Lineamiento de crédito: Contrato y Autogestionado solo se muestran si Operaciones
      // validó el pago o el correo de gerencia. Las demos no requieren validación.
      var tipoServ = String(r[10] || '').trim().toLowerCase(); // K = TIPO_SERVICIO
      var validado = String(r[27] || '').trim().toUpperCase().replace('Í', 'I'); // AB = VALIDADO_OPS
      if (tipoServ !== 'demo' && validado !== 'SI') continue;
 
      out.push({
        fila:         i + 2,
        ticket:       String(r[0]  || ''),   // A
        cliente:      String(r[3]  || ''),   // D
        contacto:     String(r[4]  || ''),   // E
        telefono:     String(r[5]  || ''),   // F
        direccion:    String(r[6]  || ''),   // G
        distrito:     String(r[7]  || ''),   // H
        industria:    String(r[8]  || ''),   // I
        modelo:       String(r[9]  || ''),   // J
        tipoServicio: String(r[10] || ''),   // K
        m2:           r[11] || '',           // L
        fragancia:    String(r[12] || ''),   // M
        precio:       r[13] || '',           // N PRECIO_ACORDADO
      });
    }
 
    Logger.log('getSolicitudesProgramadas devuelve: ' + out.length);
    return out;
 
  } catch (e) {
    Logger.log('Error en getSolicitudesProgramadas: ' + e.toString());
    return [];
  }
}
 
/**
 * Marca una fila de SOLICITUD_INSTALACION como ejecutada:
 * R técnico · T Estado = "Instalado" · U FECHA_HORA EJECUTADO.
 */
function marcarSolicitudInstalacionEjecutada(ss, data) {
  var sheet = ss.getSheetByName(CONFIG.SHEETS.INSTALACION);
  if (!sheet || !data.filaProgramada) return false;
  // Se confirma por TICKET (A) + CLIENTE (D) + Estado (T) = Programado
  var fila = ubicarSolicitud_(sheet, data.filaProgramada, data.ticket, 1, data.cliente, 4, 20);
  if (fila === -1) return false;
  sheet.getRange(fila, 18).setValue(data.tecnico || '');   // R TÉCNICO ASIGNADO
  sheet.getRange(fila, 20).setValue('Instalado');          // T Estado
  sheet.getRange(fila, 21).setValue(getNowLima());         // U FECHA_HORA EJECUTADO
  return true;
}
 
/**
 * Llamado desde el cliente (HTML) al enviar el formulario de instalación.
 */
function registrarInstalacion(data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = getSpreadsheet();
    const sheet = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
    if (!sheet) throw new Error('No se encontró la hoja: ' + CONFIG.SHEETS.REF_CLIENTES);
 
    // ID_EQUIPO con formato EQP-XXX
    const numPadded = String(parseInt(data.idEquipoNum, 10)).padStart(3, '0');
    const idEquipo = 'EQP-' + numPadded;
 
    // No permitir un ID que ya existe en REF_Clientes
    if (filaEquipoEnRef_(sheet, idEquipo) !== -1) {
      return { ok: false, mensaje: idEquipo + ' ya existe en REF_Clientes. Revisa el número del equipo.' };
    }
    if (idEnHistorialRetiros_(ss, idEquipo)) {
      return { ok: false, mensaje: idEquipo + ' ya se usó en un equipo retirado (Historial de Retiros). Usa otro número.' };
    }
    // La foto es obligatoria (es el LINK FOTO de la visita en REGISTRO_Campo)
    if (!data.fotoEquipoBase64 && !data.fotoFrascoBase64) {
      return { ok: false, mensaje: 'Falta la foto del equipo instalado.' };
    }
 
    let urlFotoEquipo = '';
    let urlFotoFrasco = '';
    if (data.fotoEquipoBase64 && data.fotoEquipoMime) {
      urlFotoEquipo = savePhotoToDrive(data.fotoEquipoBase64, data.fotoEquipoMime, 'INST_EQ_' + idEquipo + '_' + sello_() + '.jpg');
    }
    if (data.fotoFrascoBase64 && data.fotoFrascoMime) {
      urlFotoFrasco = savePhotoToDrive(data.fotoFrascoBase64, data.fotoFrascoMime, 'INST_FRAC_' + idEquipo + '_' + sello_() + '.jpg');
    }
    // Fotos adicionales: van junto con la foto del equipo (un link por línea)
    if (data.fotosExtra && data.fotosExtra.length) urlFotoEquipo = linksFotos_(urlFotoEquipo, data.fotosExtra, 'INST_' + idEquipo + '_' + sello_());
 
    const modeloFinal = data.modelo === 'otro' ? (data.modeloOtro || 'OTRO') : (data.modelo || '');
    const precio = Number(data.precioAcordado) || '';
    const nuevaFila = primeraFilaLibre_(sheet, RC.ID, RC.FILA_DATOS);
 
    const fila = [
      idEquipo,                                   // B  ID_EQUIPO
      '',                                         // C  ID_CLIENTE — se llena manual
      data.cliente       || '',                   // D
      data.direccion     || '',                   // E
      data.distrito      || '',                   // F
      modeloFinal,                                // G
      data.tipoEspacio   || '',                   // H
      Number(data.m2)    || '',                   // I
      data.fragancia     || '',                   // J
      precio,                                     // K  PRECIO MENSUAL (viene de la solicitud)
      '',                                         // L  DESCUENTO % — se llena manual
      data.industria     || '',                   // M
      Number(data.fraganciaAplicadaMl) || '',     // N  CONSUMO PROY. / fragancia aplicada
      'Activo',                                   // O  ESTADO
      '',                                         // P  ÚLT. MANTENIM.   → fórmula (se copia abajo)
      '',                                         // Q  PRÓX. MANTENIM.  → fórmula (se copia abajo)
      normalizarDistrito_(data.distrito),         // R  DISTRITO_NORM
      '',                                         // S  CONSUMO TEÓRICO  → fórmula (se copia abajo)
      data.tipoServicio  || '',                   // T  TIPO_CONTRATO (Contrato / Demo / Autogestionado)
      '',                                         // U  FECHA DE RETIRO
      '',                                         // V  ÚLT. VISITA      → fórmula (se copia abajo)
      ahora_(),                                   // W  TIMESTAMP_INSTALACION (fecha real)
      data.tecnico       || '',                   // X  TECNICO
      urlFotoEquipo,                              // Y  URL_FOTO_EQUIPO
      urlFotoFrasco,                              // Z  URL_FOTO_FRASCO
      data.observaciones || '',                   // AA OBSERVACIONES_INSTALACION
    ];
 
    sheet.getRange(nuevaFila, RC.PRIMERA_COL, 1, fila.length).setValues([fila]);
    // P, Q, S, V: mismas fórmulas que el resto de la hoja (copiadas de una fila sana)
    ponerFormulasRef_(sheet, nuevaFila);
 
    // La instalación también queda como primera visita en REGISTRO_Campo
    // (nivel al llegar 0, recarga = fragancia aplicada). Así las fórmulas de
    // ÚLT. MANTENIM. / ÚLT. VISITA toman la fecha de instalación y se calcula
    // PRÓX. MANTENIM. (+30 días).
    var avisoCampo = '';
    try {
      registrarVisitaCampo_(ss, {
        tecnico: data.tecnico, idEquipo: idEquipo, cliente: data.cliente, modelo: modeloFinal,
        tipoEspacio: data.tipoEspacio, distrito: data.distrito, m2: data.m2,
        nivelLlegada: 0, recarga: Number(data.fraganciaAplicadaMl) || 0, diasUltVisita: 0,
        fragancia: data.fragancia, cambioFragancia: 'No', nuevaFragancia: '',
        observaciones: 'Instalación' + (data.observaciones ? ' · ' + data.observaciones : ''),
      }, urlFotoEquipo || urlFotoFrasco);
    } catch (eCampo) {
      avisoCampo = ' Ojo: no se pudo registrar la visita en REGISTRO_Campo (' + eCampo.message + ').';
    }
 
    var avisoSolicitud = '';
    if (data.filaProgramada) {
      if (!marcarSolicitudInstalacionEjecutada(ss, data)) {
        avisoSolicitud = ' Ojo: no se encontró la solicitud programada para marcarla como Instalado.';
      }
    }
 
    var avisoPrecio = precio ? '' : ' Completa Precio Mensual y Descuento en REF_Clientes.';
    return { ok: true, mensaje: 'Instalación registrada. ID: ' + idEquipo + '.' + avisoPrecio + avisoSolicitud + avisoCampo };
 
  } catch (e) {
    Logger.log('Error en registrarInstalacion: ' + e.toString());
    return { ok: false, mensaje: 'Error: ' + e.toString() };
  } finally {
    lock.releaseLock();
  }
}
 
// ============================================================
// MÓDULO 3 — INCIDENCIAS
// Estructura actual de INCIDENCIAS (A→V):
// A TICKET · B SOLICITANTE · C FECHA_HORA · D TECNICO ASIGNADO · E ID_EQUIPO ·
// F CLIENTE · G MODELO · H DIRECCION · I DISTRITO · J FRAGANCIA_EQUIPO ·
// K TIPO_INCIDENCIA · L NUEVA_FRAGANCIA · M OTRO_TIPO · N SEVERIDAD ·
// O DESCRIPCION_PROBLEMA · P ACCION_TOMADA · Q ESTADO_CIERRE ·
// R REQUIERE_SEGUIMIENTO · S Fecha Programado · T Fecha Realizado ·
// U OBSERVACIONES · V URL_FOTO · W APLICO_FRAGANCIA · X ML_APLICADOS ·
// Y CUENTA_COMO_MANTENIMIENTO
// ============================================================
var INC = {
  TICKET: 1, SOLICITANTE: 2, FECHA_HORA: 3, TECNICO: 4, ID: 5, CLIENTE: 6, MODELO: 7,
  DIRECCION: 8, DISTRITO: 9, FRAGANCIA: 10, TIPO: 11, NUEVA_FRAG: 12, OTRO: 13,
  SEVERIDAD: 14, DESCRIPCION: 15, ACCION: 16, ESTADO: 17, SEGUIMIENTO: 18,
  FECHA_PROG: 19, FECHA_REAL: 20, OBS: 21, FOTO: 22, ANCHO: 22,
  // Columnas nuevas (las llena solo el técnico):
  APLICO_FRAG: 23,   // W APLICO_FRAGANCIA (Sí / No)
  ML_APLICADOS: 24,  // X ML_APLICADOS
  CUENTA_MANT: 25,   // Y CUENTA_COMO_MANTENIMIENTO (Sí / No)
};
 
/**
 * Fila del encabezado de INCIDENCIAS (la hoja se ordena a mano y el encabezado
 * no siempre está en la fila 1). Busca "TICKET" en la columna A.
 */
function filaEncabezadoIncidencias_(sheet) {
  var n = Math.min(sheet.getLastRow(), 200);
  if (n < 1) return 1;
  var colA = sheet.getRange(1, 1, n, 1).getValues();
  for (var i = 0; i < colA.length; i++) {
    if (String(colA[i][0]).trim().toUpperCase() === 'TICKET') return i + 1;
  }
  return 1;
}
 
function asegurarEncabezadosIncidencias_(sheet) {
  var fh = filaEncabezadoIncidencias_(sheet);
  var cab = sheet.getRange(fh, INC.APLICO_FRAG, 1, 3).getValues()[0];
  if (!cab[0] || !cab[1] || !cab[2]) {
    sheet.getRange(fh, INC.APLICO_FRAG, 1, 3)
      .setValues([['APLICO_FRAGANCIA', 'ML_APLICADOS', 'CUENTA_COMO_MANTENIMIENTO']])
      .setFontWeight('bold');
  }
}
 
/**
 * Si la visita por incidencia también cuenta como mantenimiento, la registra en
 * REGISTRO_Campo y aplica los cambios de mantenimiento en REF_Clientes.
 * Devuelve un texto para agregar al mensaje de respuesta.
 */
function registrarMantenimientoDesdeIncidencia_(ss, data, urlFoto) {
  if (data.cuentaMantenimiento !== 'Sí') return '';
  try {
    registrarVisitaCampo_(ss, {
      tecnico: data.tecnico, idEquipo: data.idEquipo, cliente: data.cliente, modelo: data.modelo,
      tipoEspacio: data.tipoEspacio, distrito: data.distrito,
      nivelLlegada: data.nivelLlegada,
      recarga: data.aplicoFragancia === 'Sí' ? data.mlAplicados : 0,
      diasUltVisita: data.diasUltVisita,
      fragancia: data.fraganciaEquipo,
      cambioFragancia: data.mantCambioFragancia, nuevaFragancia: data.mantNuevaFragancia,
      observaciones: 'Incidencia ' + (data.ticket || '') + (data.observaciones ? ' · ' + data.observaciones : ''),
    }, urlFoto);
    return ' También quedó registrado como mantenimiento.';
  } catch (e) {
    if (e.duplicada) return ' Ojo: no se registró como mantenimiento porque ' + e.message.charAt(0).toLowerCase() + e.message.slice(1);
    return ' Ojo: no se pudo registrar el mantenimiento en REGISTRO_Campo (' + e.message + ').';
  }
}
 
/**
 * Incidencias con ESTADO_CIERRE (Q) = "Programado".
 */
function getIncidenciasProgramadas() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEETS.INCIDENCIAS);
    if (!sheet) return [];
 
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
 
    var values = sheet.getRange(2, 1, lastRow - 1, INC.ANCHO).getValues();
    var out = [];
 
    for (var i = 0; i < values.length; i++) {
      var r = values[i];
      var estado = String(r[INC.ESTADO - 1] || '').trim().toLowerCase();
      if (estado !== 'programado') continue;
 
      out.push({
        fila:           i + 2,
        ticket:         String(r[INC.TICKET - 1]     || ''),
        idEquipo:       String(r[INC.ID - 1]         || ''),
        cliente:        String(r[INC.CLIENTE - 1]    || ''),
        modelo:         String(r[INC.MODELO - 1]     || ''),
        direccion:      String(r[INC.DIRECCION - 1]  || ''),
        distrito:       String(r[INC.DISTRITO - 1]   || ''),
        fragancia:      String(r[INC.FRAGANCIA - 1]  || ''),
        tipoIncidencia: String(r[INC.TIPO - 1]       || ''),
        nuevaFragancia: String(r[INC.NUEVA_FRAG - 1] || ''),
        otroTipo:       String(r[INC.OTRO - 1]       || ''),
      });
    }
 
    Logger.log('getIncidenciasProgramadas devuelve: ' + out.length);
    return out;
 
  } catch (e) {
    Logger.log('Error en getIncidenciasProgramadas: ' + e.toString());
    return [];
  }
}
 
/**
 * Llamado desde el cliente (HTML) al enviar el formulario de incidencias.
 * Caso 1 (normal): completa la fila programada por comercial.
 * Caso 2: incidencia nueva reportada por el técnico (fila nueva).
 */
function registrarIncidencia(data) {
  try {
    const ss = getSpreadsheet();
    const sheet = ss.getSheetByName(CONFIG.SHEETS.INCIDENCIAS);
    if (!sheet) throw new Error('No se encontró la hoja: ' + CONFIG.SHEETS.INCIDENCIAS);
 
    let urlFoto = '';
    if (data.fotoBase64 && data.fotoMime && data.fotoNombre) {
      const fileName = 'INCI_' + data.idEquipo + '_' + sello_() + '_' + data.fotoNombre;
      urlFoto = savePhotoToDrive(data.fotoBase64, data.fotoMime, fileName);
    }
    if (urlFoto) urlFoto = linksFotos_(urlFoto, data.fotosExtra, 'INCI_' + data.idEquipo + '_' + sello_());
 
    // ── Caso 1: incidencia "Programado" por comercial → se completa esa misma fila ──
    if (data.filaProgramada) {
      var fila = ubicarSolicitud_(sheet, data.filaProgramada, data.ticket, INC.TICKET, data.idEquipo, INC.ID, INC.ESTADO);
      if (fila === -1) {
        return { ok: false, mensaje: 'La incidencia ' + data.ticket + ' ya no figura como Programado. Recarga la página.' };
      }
      sheet.getRange(fila, INC.TECNICO).setValue(data.tecnico || '');
      sheet.getRange(fila, INC.SEVERIDAD, 1, 6).setValues([[
        data.severidad    || '',   // N
        data.descripcion  || '',   // O
        data.accionTomada || '',   // P
        data.estadoCierre || '',   // Q (reemplaza "Programado")
        data.seguimiento  || '',   // R
        sheet.getRange(fila, INC.FECHA_PROG).getValue(), // S se conserva
      ]]);
      sheet.getRange(fila, INC.FECHA_REAL).setValue(ahora_());           // T Fecha Realizado
      sheet.getRange(fila, INC.OBS).setValue(data.observaciones || '');     // U
      if (urlFoto) sheet.getRange(fila, INC.FOTO).setValue(urlFoto);        // V
      asegurarEncabezadosIncidencias_(sheet);
      sheet.getRange(fila, INC.APLICO_FRAG, 1, 3).setValues([[              // W X Y
        data.aplicoFragancia || '',
        data.aplicoFragancia === 'Sí' ? (Number(data.mlAplicados) || 0) : 0,
        data.cuentaMantenimiento || '',
      ]]);
 
      var extra = registrarMantenimientoDesdeIncidencia_(ss, data, urlFoto);
      return { ok: true, mensaje: 'Incidencia ' + data.ticket + ' completada.' + extra };
    }
 
    // ── Caso 2: incidencia nueva reportada por el técnico ──
    const filaNueva = [
      '',                              // A TICKET (propio del comercial)
      '',                              // B SOLICITANTE
      new Date(),                      // C FECHA_HORA
      data.tecnico          || '',     // D
      data.idEquipo         || '',     // E
      data.cliente          || '',     // F
      data.modelo           || '',     // G
      data.direccion        || '',     // H
      data.distrito         || '',     // I
      data.fraganciaEquipo  || '',     // J
      data.tipoIncidencia   || '',     // K
      data.nuevaFragancia   || '',     // L
      data.tipoOtro         || '',     // M
      data.severidad        || '',     // N
      data.descripcion      || '',     // O
      data.accionTomada     || '',     // P
      data.estadoCierre     || '',     // Q
      data.seguimiento      || '',     // R
      '',                              // S Fecha Programado
      ahora_(),                        // T Fecha Realizado
      data.observaciones    || '',     // U
      urlFoto,                         // V
      data.aplicoFragancia  || '',     // W
      data.aplicoFragancia === 'Sí' ? (Number(data.mlAplicados) || 0) : 0, // X
      data.cuentaMantenimiento || '',  // Y
    ];
    asegurarEncabezadosIncidencias_(sheet);
    sheet.appendRow(filaNueva);
 
    var extra2 = registrarMantenimientoDesdeIncidencia_(ss, data, urlFoto);
    return { ok: true, mensaje: 'Incidencia registrada correctamente.' + extra2 };
 
  } catch (e) {
    Logger.log('Error en registrarIncidencia: ' + e.toString());
    return { ok: false, mensaje: 'Error: ' + e.toString() };
  }
}
 
// ============================================================
// FUNCIONES AUXILIARES — Llamadas desde el cliente HTML
// ============================================================
 
/**
 * Equipos de REF_Clientes (Activo e Inactivo) para Mantenimiento y Salida.
 */
function getEquipos() {
  try {
    const ss = getSpreadsheet();
    const sheet = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
    if (!sheet) return [];
 
    const data = sheet.getDataRange().getValues();
    const equipos = [];
 
    for (let i = RC.FILA_DATOS - 1; i < data.length; i++) {
      const row = data[i];
      const id = String(row[1]).trim();
      if (!id || !id.startsWith('EQP')) continue;
      const estado = String(row[14] || '').trim();
      if (estado.toLowerCase() === 'retirado') continue;
 
      const ult = row[15];
      equipos.push({
        id:        id,
        cliente:   String(row[3] || ''),
        direccion: String(row[4] || ''),
        distrito:  String(row[5] || ''),
        modelo:    String(row[6] || ''),
        espacio:   String(row[7] || ''),
        fragancia: String(row[9] || ''),
        ultVisita: Object.prototype.toString.call(ult) === '[object Date]' ? ult.toISOString() : String(ult || ''),
        estado:    estado,
        tipoContrato: String(row[19] || ''),   // T TIPO_CONTRATO
      });
    }
    Logger.log('getEquipos devuelve: ' + equipos.length);
    return equipos;
 
  } catch (e) {
    Logger.log('Error en getEquipos: ' + e.toString());
    return [];
  }
}
 
/**
 * Fragancias desde REF_Fragancias (nombre en B, estado en J).
 * estado = 'ACTIVO' o 'SIN_CONSUMO'.
 */
function getFragancias() {
  try {
    const ss = getSpreadsheet();
    const sheet = ss.getSheetByName(CONFIG.SHEETS.REF_FRAGANCIAS);
    if (!sheet) return [];
 
    const data = sheet.getDataRange().getValues();
    const fragancias = [];
 
    for (let i = 3; i < data.length; i++) {
      const row = data[i];
      const nombre = String(row[1] || '').trim();
      if (!nombre || nombre.startsWith('TOTAL')) continue;
      const estadoRaw = String(row[9] || '').toUpperCase(); // J ESTADO
 
      fragancias.push({
        nombre:    nombre,
        proveedor: String(row[2] || ''),
        estado:    estadoRaw.indexOf('SIN CONSUMO') !== -1 ? 'SIN_CONSUMO' : 'ACTIVO',
      });
    }
    Logger.log('getFragancias devuelve: ' + fragancias.length);
    return fragancias;
 
  } catch (e) {
    Logger.log('Error en getFragancias: ' + e.toString());
    return [];
  }
}
 
// ============================================================
// MENÚ PERSONALIZADO — aparece en el Sheet al abrir
// ============================================================
 
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⚙️ ARDE Sistema')
    .addItem('Ver URL del formulario', 'mostrarUrlFormulario')
    .addSeparator()
    .addItem('Crear carpeta de fotos', 'crearCarpetaFotos')
    .addItem('Inicializar hoja SALIDA_Almacen', 'initSalidaSheet')
    .addSeparator()
    .addItem('Reparar fórmulas y distritos de REF_Clientes', 'repararRefClientes')
    .addToUi();
}
 
function mostrarUrlFormulario() {
  const ui = SpreadsheetApp.getUi();
  ui.alert(
    'URL del formulario',
    'Publica el script como Web App (Implementar → Nueva implementación → Aplicación web).\n\n' +
    'Acceso: Cualquier persona\n' +
    'Ejecutar como: Yo (tu cuenta)\n\n' +
    'La URL generada es la que compartes con los técnicos.',
    ui.ButtonSet.OK
  );
}
 
function crearCarpetaFotos() {
  try {
    const folder = getPhotosFolder();
    SpreadsheetApp.getUi().alert('✅ Carpeta lista: ' + folder.getName() + '\nURL: ' + folder.getUrl());
  } catch (e) {
    SpreadsheetApp.getUi().alert('❌ Error: ' + e.toString());
  }
}
 
/**
 * EJECUTAR CUANDO HAGA FALTA (menú ⚙️ ARDE Sistema o editor → repararRefClientes → ▶).
 * 1. Revisa P (ÚLT. MANTENIM.), Q (PRÓX. MANTENIM.), S (CONSUMO TEÓRICO) y V (ÚLT. VISITA)
 *    en todas las filas con equipo. Donde hay una fecha fija, un #ERROR o la celda vacía,
 *    repone la fórmula copiándola de una fila sana (iguales a las del libro).
 * 2. Completa DISTRITO_NORM (R) solo donde está vacío.
 * No toca ninguna otra columna. Es seguro ejecutarla más de una vez.
 */
function repararRefClientes() {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
  var lastRow = sheet.getLastRow();
  if (lastRow < RC.FILA_DATOS) return;
  var n = lastRow - RC.FILA_DATOS + 1;

  var ids  = sheet.getRange(RC.FILA_DATOS, RC.ID, n, 1).getValues();
  var dist = sheet.getRange(RC.FILA_DATOS, RC.DISTRITO, n, 1).getValues();
  var norm = sheet.getRange(RC.FILA_DATOS, RC.DIST_NORM, n, 1).getValues();
  var form = sheet.getRange(RC.FILA_DATOS, 16, n, 7).getFormulas();       // P..V
  var vals = sheet.getRange(RC.FILA_DATOS, 16, n, 7).getDisplayValues(); // para detectar #ERROR / #REF!

  var modelo = filaModeloRef_(sheet, -1);
  var reparadas = [], conNorm = 0, normNuevos = [];
  for (var i = 0; i < n; i++) {
    var fila = RC.FILA_DATOS + i;
    var tieneId = String(ids[i][0]).trim() !== '';
    var mala = tieneId && [0, 1, 3, 6].some(function(c){ return !form[i][c] || /^#/.test(String(vals[i][c])); });
    if (mala) { ponerFormulasRef_(sheet, fila, modelo === fila ? -1 : modelo); reparadas.push(String(ids[i][0])); }
    var actual = norm[i][0];
    if (tieneId && (actual === '' || actual === null)) { normNuevos.push([normalizarDistrito_(dist[i][0])]); conNorm++; }
    else normNuevos.push([actual]);
  }
  sheet.getRange(RC.FILA_DATOS, RC.DIST_NORM, n, 1).setValues(normNuevos);

  var msg = 'Listo: fórmulas P/Q/S/V repuestas en ' + reparadas.length + ' fila(s)' +
    (reparadas.length ? ' (' + reparadas.slice(0, 30).join(', ') + (reparadas.length > 30 ? '…' : '') + ')' : '') +
    '; DISTRITO_NORM completado en ' + conNorm + ' fila(s).' + (modelo < 0 ? ' Ojo: no había fila sana para copiar, se usaron las fórmulas de respaldo.' : '');
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* ejecutado desde el editor */ }
  return msg;
}

// ============================================================
// MÓDULO 4 — SALIDA DE ALMACÉN
// Escribe en hoja: SALIDA_Almacen
// ============================================================
 
function initSalidaSheet() {
  const ss = getSpreadsheet();
  const sheet = getOrCreateSheet(ss, CONFIG.SHEETS.SALIDA);
  if (sheet.getLastRow() === 0) {
    const headers = [
      'TIMESTAMP', 'FECHA_HORA', 'TECNICO', 'TIPO_SALIDA', 'DESTINO', 'FRAGANCIA',
      'VOLUMEN_ML', 'ID_EQUIPO', 'CLIENTE', 'MODELO', 'DISTRITO', 'FRAGANCIA_EQUIPO',
      'OBSERVACIONES', 'URL_FOTO',
    ];
    sheet.appendRow(headers);
    const hr = sheet.getRange(1, 1, 1, headers.length);
    hr.setFontWeight('bold');
    hr.setBackground('#1e3a5f');
    hr.setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    Logger.log('Hoja SALIDA_Almacen inicializada.');
  } else {
    Logger.log('Hoja SALIDA_Almacen ya tiene datos.');
  }
}
 
function registrarSalida(data) {
  try {
    const ss = getSpreadsheet();
    const sheet = getOrCreateSheet(ss, CONFIG.SHEETS.SALIDA);
    if (sheet.getLastRow() === 0) initSalidaSheet();
 
    let urlFoto = '';
    if (data.fotoBase64 && data.fotoMime) {
      const fn = 'SALIDA_' + (data.idEquipo || data.fragancia || 'ALM') + '_' + sello_() + '.jpg';
      urlFoto = savePhotoToDrive(data.fotoBase64, data.fotoMime, fn);
    }
    if (urlFoto) urlFoto = linksFotos_(urlFoto, data.fotosExtra, 'SALIDA_' + (data.idEquipo || 'ALM') + '_' + sello_());
 
    const fila = [
      new Date(),
      getNowLima(),
      data.tecnico         || '',
      data.tipoSalida      || '',
      data.destino         || '',
      data.fragancia       || '',
      Number(data.volumenMl) || '',
      data.idEquipo        || '',
      data.cliente         || '',
      data.modelo          || '',
      data.distrito        || '',
      data.fraganciaEquipo || '',
      data.observaciones   || '',
      urlFoto,
    ];
 
    sheet.appendRow(fila);
 
    return { ok: true, mensaje: 'Salida registrada correctamente.' };
 
  } catch (e) {
    Logger.log('Error en registrarSalida: ' + e.toString());
    return { ok: false, mensaje: 'Error: ' + e.toString() };
  }
}
 
// ============================================================
// MÓDULO 5 — RETIRO DE EQUIPO
// SOLICITUD_RETIRO: A Ticket · B FECHA_HORA · C SOLICITANTE · D ID_EQUIPO ·
// E CLIENTE · F MODELO · G DIRECCION · H DISTRITO · I MOTIVO_RETIRO ·
// J OBSERVACIONES COMERCIALES · K TÉCNICO ASIGNADO · L ESTADO ·
// M FECHA PROGRAMADO (manual) · N FECHA EJECUTADO · O OBSERVACIONES_TECNICO ·
// P URL_FOTO_RETIRO
// ============================================================
 
/**
 * Retiros con ESTADO (L) = "Programado".
 */
function getRetirosProgramados() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEETS.RETIRO);
    if (!sheet) return [];
 
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
 
    var values = sheet.getRange(2, 1, lastRow - 1, 13).getValues(); // A..M
    var out = [];
 
    for (var i = 0; i < values.length; i++) {
      var r = values[i];
      var estado = String(r[11] || '').trim().toLowerCase(); // L
      if (estado !== 'programado') continue;
 
      out.push({
        fila:      i + 2,
        ticket:    String(r[0] || ''), // A
        idEquipo:  String(r[3] || ''), // D
        cliente:   String(r[4] || ''), // E
        modelo:    String(r[5] || ''), // F
        direccion: String(r[6] || ''), // G
        distrito:  String(r[7] || ''), // H
        motivo:    String(r[8] || ''), // I
      });
    }
 
    Logger.log('getRetirosProgramados devuelve: ' + out.length);
    return out;
 
  } catch (e) {
    Logger.log('Error en getRetirosProgramados: ' + e.toString());
    return [];
  }
}
 
/**
 * Retiro de equipo:
 * 1) Completa la fila de SOLICITUD_RETIRO (técnico, estado Retirado, fecha
 *    ejecutado, observaciones y foto).
 * 2) Mueve el equipo de REF_Clientes a "Historial de Retiros" (fila completa,
 *    prefijo RET-, ESTADO Retirado, fecha de retiro y detalle en AB..AF) y lo
 *    borra de REF_Clientes.
 */
function registrarRetiro(data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = getSpreadsheet();
    var shRetiro = ss.getSheetByName(CONFIG.SHEETS.RETIRO);
    if (!shRetiro) throw new Error('No se encontró la hoja ' + CONFIG.SHEETS.RETIRO);
 
    var fila = ubicarSolicitud_(shRetiro, data.filaProgramada, data.ticket, 1, data.idEquipo, 4, 12);
    if (fila === -1) {
      return { ok: false, mensaje: 'El retiro ' + data.ticket + ' ya no figura como Programado. Recarga la página.' };
    }
 
    var urlFoto = '';
    if (data.fotoBase64 && data.fotoMime && data.fotoNombre) {
      urlFoto = savePhotoToDrive(data.fotoBase64, data.fotoMime, 'RETIRO_' + data.idEquipo + '_' + sello_() + '_' + data.fotoNombre);
    }
    if (urlFoto) urlFoto = linksFotos_(urlFoto, data.fotosExtra, 'RETIRO_' + data.idEquipo + '_' + sello_());
 
    // 1) SOLICITUD_RETIRO
    asegurarEncabezado_(shRetiro, 15, 'OBSERVACIONES_TECNICO');
    asegurarEncabezado_(shRetiro, 16, 'URL_FOTO_RETIRO');
    shRetiro.getRange(fila, 11).setValue(data.tecnico || '');        // K TÉCNICO ASIGNADO
    shRetiro.getRange(fila, 12).setValue('Retirado');                // L ESTADO
    shRetiro.getRange(fila, 14).setValue(getNowLima());              // N FECHA EJECUTADO
    shRetiro.getRange(fila, 15).setValue(data.observaciones || '');  // O
    if (urlFoto) shRetiro.getRange(fila, 16).setValue(urlFoto);      // P
 
    // 2) REF_Clientes → Historial de Retiros
    var movido = moverEquipoAHistorial_(ss, data.idEquipo, ahora_(), {
      tecnico: data.tecnico, motivo: data.motivo, observaciones: data.observaciones, urlFoto: urlFoto,
    });
 
    var mensaje = movido
      ? 'Retiro registrado. ' + data.idEquipo + ' pasó a Historial de Retiros.'
      : 'Retiro registrado. Ojo: ' + data.idEquipo + ' no estaba en REF_Clientes (¿ya se había movido?).';
    return { ok: true, mensaje: mensaje };
 
  } catch (e) {
    Logger.log('Error en registrarRetiro: ' + e.toString());
    return { ok: false, mensaje: 'Error: ' + e.toString() };
  } finally {
    lock.releaseLock();
  }
}
 
// ============================================================
// MÓDULO 6 — CAMBIO DE EQUIPO
// SOLICITUD_CAMBIO: A TICKET · B FECHA_HORA · C SOLICITANTE · D ID_EQUIPO ·
// E CLIENTE · F MODELO ACTUAL · G MODELO NUEVO · H DIRECCION · I DISTRITO ·
// J MOTIVO DEL CAMBIO · K OBSERVACIONES · L TÉCNICO ASIGNADO ·
// M ESTADO ("Programado"/"Realizado") · N FECHA PROGRAMADO (manual) · O FECHA EJECUTADO
// ============================================================
 
function getCambiosProgramados() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEETS.CAMBIO);
    if (!sheet) return [];
 
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
 
    var values = sheet.getRange(2, 1, lastRow - 1, 15).getValues(); // A..O
    var out = [];
 
    for (var i = 0; i < values.length; i++) {
      var r = values[i];
      var estado = String(r[12] || '').trim().toLowerCase(); // M
      if (estado !== 'programado') continue;
 
      out.push({
        fila:         i + 2,
        ticket:       String(r[0] || ''), // A
        idEquipo:     String(r[3] || ''), // D
        cliente:      String(r[4] || ''), // E
        modeloActual: String(r[5] || ''), // F
        modeloNuevo:  String(r[6] || ''), // G
        direccion:    String(r[7] || ''), // H
        distrito:     String(r[8] || ''), // I
        motivo:       String(r[9] || ''), // J
      });
    }
 
    Logger.log('getCambiosProgramados devuelve: ' + out.length);
    return out;
 
  } catch (e) {
    Logger.log('Error en getCambiosProgramados: ' + e.toString());
    return [];
  }
}
 
function registrarCambioEquipo(data) {
  try {
    var ss = getSpreadsheet();
    var shCambio = ss.getSheetByName(CONFIG.SHEETS.CAMBIO);
    if (!shCambio) throw new Error('No se encontró la hoja ' + CONFIG.SHEETS.CAMBIO);
 
    var fila = ubicarSolicitud_(shCambio, data.filaProgramada, data.ticket, 1, data.idEquipo, 4, 13);
    if (fila === -1) {
      return { ok: false, mensaje: 'El cambio ' + data.ticket + ' ya no figura como Programado. Recarga la página.' };
    }
 
    // 1) SOLICITUD_CAMBIO
    shCambio.getRange(fila, 11).setValue(data.observaciones || '');  // K OBSERVACIONES
    shCambio.getRange(fila, 12).setValue(data.tecnico || '');        // L TÉCNICO ASIGNADO
    shCambio.getRange(fila, 13).setValue('Realizado');               // M ESTADO
    shCambio.getRange(fila, 15).setValue(getNowLima());              // O FECHA EJECUTADO
 
    // 2) REF_Clientes: nuevo modelo
    var aviso = '';
    var ref = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
    var filaRef = ref ? filaEquipoEnRef_(ref, data.idEquipo) : -1;
    if (filaRef !== -1 && data.modeloNuevo) {
      ref.getRange(filaRef, RC.MODELO).setValue(data.modeloNuevo);
    } else {
      aviso = ' Ojo: no se encontró ' + data.idEquipo + ' en REF_Clientes para actualizar el modelo.';
    }
 
    return { ok: true, mensaje: 'Cambio de equipo registrado correctamente.' + aviso };
 
  } catch (e) {
    Logger.log('Error en registrarCambioEquipo: ' + e.toString());
    return { ok: false, mensaje: 'Error: ' + e.toString() };
  }
}
 
// ============================================================
// MÓDULO 7 — TRASLADO DE EQUIPO
// Solicitud_Traslado: A TICKET · B FECHA_HORA · C SOLICITANTE · D ID_EQUIPO ·
// E CLIENTE · F MODELO · G DIRECCION_ACTUAL · H DISTRITO_ACTUAL ·
// I DIRECCION_NUEVA · J DISTRITO_NUEVO · K UBICACION_INSTALAR ·
// L TÉCNICO ASIGNADO · M ESTADO · N FECHA DE PROGRAMADO (manual) ·
// O FECHA EJECUTADO · P OBSERVACIONES_TECNICO
// ============================================================
 
function getTrasladosProgramados() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEETS.TRASLADO);
    if (!sheet) return [];
 
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
 
    var values = sheet.getRange(2, 1, lastRow - 1, 13).getValues(); // A..M
    var out = [];
 
    for (var i = 0; i < values.length; i++) {
      var r = values[i];
      var estado = String(r[12] || '').trim().toLowerCase(); // M
      if (estado !== 'programado') continue;
 
      out.push({
        fila:            i + 2,
        ticket:          String(r[0]  || ''), // A
        idEquipo:        String(r[3]  || ''), // D
        cliente:         String(r[4]  || ''), // E
        modelo:          String(r[5]  || ''), // F
        direccionActual: String(r[6]  || ''), // G
        distritoActual:  String(r[7]  || ''), // H
        direccionNueva:  String(r[8]  || ''), // I
        distritoNuevo:   String(r[9]  || ''), // J
        ubicacion:       String(r[10] || ''), // K
      });
    }
 
    Logger.log('getTrasladosProgramados devuelve: ' + out.length);
    return out;
 
  } catch (e) {
    Logger.log('Error en getTrasladosProgramados: ' + e.toString());
    return [];
  }
}
 
/**
 * Traslado ejecutado:
 * 1) Solicitud_Traslado: L técnico · M "Realizado" · O fecha ejecutado · P observaciones.
 * 2) REF_Clientes: E dirección nueva · F distrito nuevo · R DISTRITO_NORM.
 */
function registrarTraslado(data) {
  try {
    var ss = getSpreadsheet();
    var sh = ss.getSheetByName(CONFIG.SHEETS.TRASLADO);
    if (!sh) throw new Error('No se encontró la hoja ' + CONFIG.SHEETS.TRASLADO);
 
    var fila = ubicarSolicitud_(sh, data.filaProgramada, data.ticket, 1, data.idEquipo, 4, 13);
    if (fila === -1) {
      return { ok: false, mensaje: 'El traslado ' + data.ticket + ' ya no figura como Programado. Recarga la página.' };
    }
 
    // La dirección nueva se toma de la propia solicitud (no del navegador)
    var sol = sh.getRange(fila, 1, 1, 11).getValues()[0];
    var dirNueva  = String(sol[8] || '').trim();  // I
    var distNuevo = String(sol[9] || '').trim();  // J
 
    // 1) Solicitud_Traslado
    asegurarEncabezado_(sh, 16, 'OBSERVACIONES_TECNICO');
    sh.getRange(fila, 12).setValue(data.tecnico || '');        // L TÉCNICO ASIGNADO
    sh.getRange(fila, 13).setValue('Realizado');               // M ESTADO
    sh.getRange(fila, 15).setValue(getNowLima());              // O FECHA EJECUTADO
    sh.getRange(fila, 16).setValue(data.observaciones || '');  // P OBSERVACIONES_TECNICO
 
    // 2) REF_Clientes
    var ref = ss.getSheetByName(CONFIG.SHEETS.REF_CLIENTES);
    var filaRef = ref ? filaEquipoEnRef_(ref, data.idEquipo) : -1;
    if (filaRef === -1) {
      return { ok: true, mensaje: 'Traslado registrado. Ojo: no se encontró ' + data.idEquipo + ' en REF_Clientes; actualiza la dirección a mano.' };
    }
    ref.getRange(filaRef, RC.DIRECCION).setValue(dirNueva);
    ref.getRange(filaRef, RC.DISTRITO).setValue(distNuevo);
    ref.getRange(filaRef, RC.DIST_NORM).setValue(normalizarDistrito_(distNuevo));
 
    return { ok: true, mensaje: 'Traslado registrado. ' + data.idEquipo + ' ahora figura en ' + dirNueva + ' (' + distNuevo + ').' };
 
  } catch (e) {
    Logger.log('Error en registrarTraslado: ' + e.toString());
    return { ok: false, mensaje: 'Error: ' + e.toString() };
  }
}

// ¿El ID ya existe en "Historial de Retiros"? (columna B: EQP-XXX o RET-EQP-XXX)
function idEnHistorialRetiros_(ss, idEquipo) {
  var h = ss.getSheetByName(CONFIG.SHEETS.HIST_RETIROS);
  if (!h || h.getLastRow() < 2) return false;
  var buscado = String(idEquipo).trim().toUpperCase();
  var ids = h.getRange(1, 2, h.getLastRow(), 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    var v = String(ids[i][0]).trim().toUpperCase().replace(/^RET-/, '');
    if (v === buscado) return true;
  }
  return false;
}

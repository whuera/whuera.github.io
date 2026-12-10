/**
 * Google Apps Script — Receptor de datos del modal de bienvenida
 * Versión: GET con parámetros en URL (más confiable sin autenticación)
 *
 * INSTRUCCIONES DE DESPLIEGUE:
 * 1. Abre la hoja de cálculo:
 *    https://docs.google.com/spreadsheets/d/1UNiXI7FDYq7L_74i9ZmWObtYpvaDZljJ2zVbIH-_cfg/edit
 *
 * 2. Ve a  Extensiones → Apps Script
 *
 * 3. Borra TODO el código existente y pega este archivo completo
 *
 * 4. Haz clic en  Implementar → Nueva implementación  (o editar la existente)
 *    - Tipo: Aplicación web
 *    - Ejecutar como: Yo (tu cuenta Google)
 *    - Quién tiene acceso: *** Cualquier persona ***
 *      (NO "Cualquier persona con una cuenta de Google" — debe ser sin restricción)
 *
 * 5. Haz clic en "Implementar"
 *    - Si te pide autorización, acepta todos los permisos
 *    - Copia la URL que aparece al final (termina en /exec)
 *
 * 6. En index.html línea ~706, reemplaza la URL actual con la nueva:
 *    const SHEETS_ENDPOINT = 'https://script.google.com/macros/s/TU_ID/exec';
 *
 * IMPORTANTE: Cada vez que edites este script debes crear una NUEVA implementación.
 */

var SPREADSHEET_ID = '1UNiXI7FDYq7L_74i9ZmWObtYpvaDZljJ2zVbIH-_cfg';

function doGet(e) {
  try {
    var ss    = SpreadsheetApp.openById(SPREADSHEET_ID);
    var sheet = ss.getActiveSheet();

    // Agrega cabeceras si la hoja está vacía
    if (sheet.getLastRow() === 0) {
      var header = sheet.getRange(1, 1, 1, 4);
      header.setValues([['Fecha', 'Nombre', 'Email', 'Empresa']]);
      header.setFontWeight('bold');
      header.setBackground('#4a86e8');
      header.setFontColor('#ffffff');
    }

    var fecha   = e.parameter.fecha   || Utilities.formatDate(new Date(), 'America/Guayaquil', 'dd/MM/yyyy HH:mm:ss');
    var nombre  = e.parameter.nombre  || '';
    var email   = e.parameter.email   || '';
    var empresa = e.parameter.empresa || '';

    sheet.appendRow([fecha, nombre, email, empresa]);

    // Los correos nunca deben romper el registro en la hoja
    try { enviarCorreos(nombre, email, empresa, fecha); } catch (mailErr) { Logger.log(mailErr); }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

var CV_URL = 'https://whuera.github.io/';
var EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/**
 * Envía (1) aviso al dueño del script y (2) agradecimiento al visitante.
 * El endpoint es público, así que: se valida el email, se recortan los campos
 * y el agradecimiento se envía una sola vez por email (PropertiesService),
 * para que nadie use el script como relay de spam.
 */
function enviarCorreos(nombre, email, empresa, fecha) {
  nombre  = String(nombre).slice(0, 100);
  empresa = String(empresa).slice(0, 100);
  email   = String(email).trim().toLowerCase().slice(0, 150);

  // 1) Aviso para ti (llega a la cuenta que ejecuta el script)
  var owner = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({
    to: owner,
    subject: 'Nuevo visitante en tu CV: ' + (nombre || 'Sin nombre') + (empresa ? ' (' + empresa + ')' : ''),
    body: 'Alguien se registró en tu CV:\n\n' +
          'Nombre:  ' + nombre + '\n' +
          'Email:   ' + email + '\n' +
          'Empresa: ' + empresa + '\n' +
          'Fecha:   ' + fecha + '\n',
    replyTo: EMAIL_RE.test(email) ? email : owner
  });

  // 2) Agradecimiento al visitante
  if (!EMAIL_RE.test(email)) return;
  // Una sola vez por email, para siempre: se marca en las propiedades del script
  var props = PropertiesService.getScriptProperties();
  var key = 'thx_' + Utilities.base64EncodeWebSafe(email);
  if (props.getProperty(key)) return;
  props.setProperty(key, new Date().toISOString());

  var saludo = nombre ? 'Hola ' + nombre + ',' : 'Hola,';
  MailApp.sendEmail({
    to: email,
    subject: 'Gracias por visitar mi perfil profesional',
    name: 'William Huera',
    replyTo: owner,
    body: saludo + '\n\n' +
          'Gracias por visitar mi CV y compartir tus datos. ' +
          'Me pondré en contacto contigo pronto.\n\n' +
          'Si quieres, puedes agendar una reunión directamente aquí:\n' +
          'https://calendar.app.google/XAxKpgkTgd7bmVFv6\n\n' +
          'Mi CV: ' + CV_URL + '\n\n' +
          'Saludos,\nWilliam Huera'
  });
}

// Prueba de correos — ejecútala desde el editor (te llegan los 2 correos a ti)
function testCorreos() {
  var yo = Session.getEffectiveUser().getEmail();
  enviarCorreos('Prueba Manual', yo, 'Empresa de Prueba', new Date().toString());
}

// Función de prueba — ejecútala manualmente desde el editor de Apps Script
// para verificar que el script tiene acceso a la hoja antes de deployar
function testInsert() {
  var ss    = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getActiveSheet();

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Fecha', 'Nombre', 'Email', 'Empresa']);
  }

  sheet.appendRow([
    Utilities.formatDate(new Date(), 'America/Guayaquil', 'dd/MM/yyyy HH:mm:ss'),
    'Prueba Manual',
    'prueba@test.com',
    'Empresa de Prueba'
  ]);

  Logger.log('Fila insertada correctamente en la hoja.');
}

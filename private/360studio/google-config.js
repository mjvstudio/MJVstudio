/* =====================================================================
   GOOGLE DRIVE EN EL 360 STUDIO (tu web)

   Sirve para Archivo → "Guardar en Google Drive" (elegís la carpeta), "Abrir desde Google
   Drive" y "Cargar escenas desde Google Drive" (elegís la carpeta con las imágenes).
   El Studio puede ver tus carpetas, pero solo modifica los archivos que él mismo crea.

   CONFIGURACIÓN (ya hecha): proyecto "MJV 360 Studio" en console.cloud.google.com con
   Google Drive API y Google Picker API habilitadas, pantalla de consentimiento en modo prueba con los Gmail del
   equipo como "Usuarios de prueba", y un ID de cliente web con los orígenes
   https://www.mjvstudio.com y https://mjvstudio.com.

   AL ENTRAR: como la app está en modo prueba, Google muestra "Google no verificó esta app":
   tocá "Continuar".
   ===================================================================== */
window.MJV_GOOGLE = {
    clientId: '883634123151-ueme50mvtsp13r50t4o2ff51b71lhs19.apps.googleusercontent.com'
};

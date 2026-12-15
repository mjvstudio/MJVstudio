/* =====================================================================
   GOOGLE DRIVE EN EL 360 STUDIO (tu web)

   Sirve para Archivo → "Guardar en Google Drive" y "Abrir desde Google Drive".
   El Studio solo ve y toca los archivos que él mismo crea en tu Drive
   (carpeta "MJV 360 Studio - Proyectos guardados"); el resto de tu Drive no lo lee.

   CONFIGURACIÓN (ya hecha): proyecto "MJV 360 Studio" en console.cloud.google.com con
   Google Drive API habilitada, pantalla de consentimiento en modo prueba con los Gmail del
   equipo como "Usuarios de prueba", y un ID de cliente web con los orígenes
   https://www.mjvstudio.com y https://mjvstudio.com.

   AL ENTRAR: como la app está en modo prueba, Google muestra "Google no verificó esta app":
   tocá "Continuar".
   ===================================================================== */
window.MJV_GOOGLE = {
    clientId: '883634123151-ueme50mvtsp13r50t4o2ff51b71lhs19.apps.googleusercontent.com'
};

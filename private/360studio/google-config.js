/* =====================================================================
   GOOGLE DRIVE EN EL 360 STUDIO (tu web)

   Cada proyecto vive en una carpeta "<Proyecto> - 360studio" en el lugar de tu Drive que elijas:
     proyecto.mjv360.json  · configuración del recorrido (se guarda sola)
     Renders/              · subí acá las imágenes 360° o carpetas con las 6 caras
     Planos/               · los planos
     _studio/              · lo que genera el Studio para el visor (no hace falta tocarla)
   Cuando cambia algo en Renders o Planos, aparece un puntito en la lista de escenas para actualizar.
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

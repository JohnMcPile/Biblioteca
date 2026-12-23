# I libri di casa

Catalogo dei libri di casa, da telefono o computer. L'app è in questo repository; i libri e le foto stanno in un secondo repository, privato, e si salvano con le API di GitHub.

## Installazione (una volta sola)

1. **Repository dei dati.** Crea un repository **privato** chiamato `libri-dati`: https://github.com/new?name=libri-dati&visibility=private. Spunta "Add a README file".
2. **Repository dell'app.** Crea un repository **pubblico**, qui `Biblioteca`. Carica tutti i file di questa cartella (Add file > Upload files). Con il piano gratuito GitHub Pages funziona solo dai repository pubblici: qui c'è solo il programma, non i tuoi libri.
3. **Il tuo nome utente.** In `config.js` scrivi il tuo nome utente GitHub tra gli apici di `proprietario`. Così non va digitato su ogni dispositivo.
4. **Pagina web.** Nel repository dell'app: Settings > Pages > Source "Deploy from a branch", ramo `main`, cartella `/ (root)`, Save. Dopo qualche minuto l'app è su `https://johnmcpile.github.io/Biblioteca/`.
5. **Chiave di accesso.** Apri https://github.com/settings/personal-access-tokens/new?name=Libri%20di%20casa&contents=write&expires_in=366 e scegli "Only select repositories" > `libri-dati`. Controlla che tra i permessi ci sia "Contents: Read and write", poi genera e copia la chiave.
6. **Primo ingresso.** Apri l'app, inserisci il tuo nome e la chiave, poi tocca Entra.

## Parenti

Manda loro l'indirizzo dell'app e la chiave. Ognuno inserisce il proprio nome e la chiave una volta su ogni dispositivo e può consultare, aggiungere, modificare ed eliminare. Non serve un account GitHub.

- La chiave apre solo il repository `libri-dati`. Chi la possiede può cambiare o cancellare tutto il catalogo: dalla in privato e non scriverla mai nei file dell'app.
- La chiave è la stessa per tutti. Per togliere l'accesso a una persona, elimina la chiave su GitHub, creane una nuova e dalla agli altri.
- Scade dopo un anno: a quel punto creane una nuova e inseriscila in Impostazioni.

## Aggiungere un libro

- **Codice a barre**: dalla foto legge l'ISBN e cerca i dati su Open Library, gratis. Non tutti i libri italiani ci sono, e i libri più vecchi non hanno il codice.
- **Foto della copertina**: diventa la copertina nel catalogo. Per ricavarne anche titolo e scrittore serve una chiave API di Claude, a pagamento, da inserire in Impostazioni. È facoltativa, e resta sul dispositivo di chi la inserisce.
- **Più foto insieme**: con "Scegli una o più foto" selezioni tante copertine e controlli una scheda dopo l'altra.
- **A mano**: basta il titolo.
- **Anno e dati mancanti**: l'app li cerca su internet dopo la foto, o con il pulsante nella scheda di modifica. Senza chiave Claude usa Open Library, gratis, che dà l'anno dell'edizione più antica nel suo archivio: non sempre è quello del tuo libro, quindi va controllato. Con la chiave cerca su tutto il web anche l'anno della tua edizione.

## Generi, recensioni e commenti

Ogni genere ha il suo colore su dorsi, copertine e filtri. Se scrivi un genere tuo, l'app gli assegna un colore fisso.

Nella scheda di ogni libro si danno le stelle e si lasciano commenti, visibili a tutti quelli che hanno la chiave. Il nome si scrive una volta sola, insieme alla chiave di accesso, e firma le recensioni e i libri aggiunti. L'app non lo verifica.

Per avere l'icona sul telefono: menu del browser > Aggiungi alla schermata Home.

## Se qualcosa va storto

Ogni salvataggio è un commit in `libri-dati`: dalla cronologia di `libri.json` si recuperano le versioni precedenti.

## File

`app.js` interfaccia · `archivio.js` salvataggio su GitHub · `lettura.js` codice a barre, Open Library, Claude · `config.js` impostazioni pubbliche · `zxing.min.js` lettore di codici a barre ([ZXing](https://github.com/zxing-js/library) 0.21.3, licenza MIT)

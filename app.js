// ==========================================================
// Kuckucks-Bähnel Kassenapp
// ==========================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, onSnapshot,
  increment, collection, addDoc, serverTimestamp, query,
  orderBy, limit, deleteDoc, getDocs, where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// ---------------------------------------------------------
// TODO: Hier dieselbe Firebase-Projektkonfiguration eintragen
// wie in der Fahrgastzählapp (app.js dort), damit beide Apps
// auf dieselbe Datenbank zugreifen.
// Firebase-Konsole -> Projekteinstellungen -> "Meine Apps" -> Web-App
// ---------------------------------------------------------
const firebaseConfig = {
  apiKey: "AIzaSyCpfHTMh8zx2hmcxjF-ayIjW0lFtJcBtSM",
  authDomain: "kuckuck-fahrkarten.firebaseapp.com",
  databaseURL: "https://kuckuck-fahrkarten-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "kuckuck-fahrkarten",
  storageBucket: "kuckuck-fahrkarten.firebasestorage.app",
  messagingSenderId: "732559401683",
  appId: "1:732559401683:web:dbfb8ef56c85c73de46a26"
};

// TODO: Web-App-URL des Google Apps Script (endet auf "/exec"), siehe
// google-apps-script.gs für Code + Einrichtung. Leer lassen/Platzhalter
// stehen lassen, um die Google-Sheets-Übertragung vorerst zu deaktivieren.
const GOOGLE_SHEETS_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbxCcl_HOSmDsKFRPWv6T2H2KNoYQ3N0z8EE2hI58OzYCb5ipMTTXWgxGil8RyazrWCZ/exec";



const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);

const authReady = new Promise((resolve) => {
  onAuthStateChanged(auth, (user) => { if (user) resolve(user); });
});
onAuthStateChanged(auth, handleAuthState);

// ---------------------------------------------------------
// Konstanten & Hilfsfunktionen
// ---------------------------------------------------------
const LS_KEY = "kb_kasse_session_v1";
const STANDORT_LABEL_BASIS = { neustadt: "Neustadt", lambrecht: "Lambrecht", elmstein: "Elmstein", schulung: "🎓 Schulung" };
// Schulungs-Standorte heißen "schulung" + Zufallskennung (je Zurücksetzen ein neuer, leerer Übungsbereich) -> alle zeigen "Schulung"
const STANDORT_LABEL = new Proxy(STANDORT_LABEL_BASIS, {
  get: (t, k) => (typeof k === "string" && k.startsWith("schulung")) ? t.schulung : t[k]
});
const LS_SCHULUNG = "kb_schulung_id_v1";
// Schulung: Fahrten kommen aus der Schulungsumgebung des Fahrgastzählers ("schulung_fahrten"), nie aus den echten "fahrten".
const SCHULUNG_FAHRTEN = "schulung_fahrten";
const SCHULUNG_SCAN = "schulung_scan"; // Ablage des Shop-Scanners: schulung_scan/{uid}/eintraege/{Code}
const fahrtenColFuer = (schulung) => (schulung ? SCHULUNG_FAHRTEN : "fahrten");
const basisStandort = (st) => (typeof st === "string" && st.startsWith("schulung")) ? "schulung" : st;
function schulungId() {
  let id = null;
  try { id = localStorage.getItem(LS_SCHULUNG); } catch (e) { /* ignorieren */ }
  if (!id) id = neueSchulungId();
  return id;
}
function neueSchulungId() {
  const id = "schulung" + Math.random().toString(36).replace(/[^a-z0-9]/g, "").slice(0, 5);
  try { localStorage.setItem(LS_SCHULUNG, id); } catch (e) { /* ignorieren */ }
  return id;
}

const MUENZEN = [
  { wert: 500, label: "500 €-Schein" },
  { wert: 200, label: "200 €-Schein" },
  { wert: 100, label: "100 €-Schein" },
  { wert: 50, label: "50 €-Schein" },
  { wert: 20, label: "20 €-Schein" },
  { wert: 10, label: "10 €-Schein" },
  { wert: 5, label: "5 €-Schein" },
  { wert: 2, label: "2 €-Münze" },
  { wert: 1, label: "1 €-Münze" },
  { wert: 0.5, label: "50 Cent" },
  { wert: 0.2, label: "20 Cent" },
  { wert: 0.1, label: "10 Cent" },
  { wert: 0.05, label: "5 Cent" },
  { wert: 0.02, label: "2 Cent" },
  { wert: 0.01, label: "1 Cent" }
];

// Stückelung für den Kassenbestand-Zähler (Anfangs-/Endbestand) – bewusst nur
// die vom Nutzer genannten Werte, nicht die volle Rückgeld-Stückelung.
const KASSEN_STUECKELUNG = [
  { cents: 10000, label: "100 €" },
  { cents: 5000, label: "50 €" },
  { cents: 2000, label: "20 €" },
  { cents: 1000, label: "10 €" },
  { cents: 500, label: "5 €" },
  { cents: 200, label: "2 €" },
  { cents: 100, label: "1 €" },
  { cents: 50, label: "50 Ct" },
  { cents: 20, label: "20 Ct" },
  { cents: 10, label: "10 Ct" },
  { cents: 5, label: "5 Ct" }
];
// Fahrkartenarten. "kategorie" ordnet einer Ticketart die Fahrgast-Zählkategorie
// der Fahrgastzählapp zu (einzelperson / familien). "personen" gibt an, wie
// viele Fahrgäste EIN verkauftes Ticket dieser Art zählt (ein Familienticket
// steht für 4 Personen), damit ein Verkauf automatisch die passenden
// Fahrgäste mitzählt.
const TICKET_TYPES = [
  { key: "ea", label: "Einfache Fahrt Erwachsene", kategorie: "einzelperson", personen: 1 },
  { key: "ra", label: "Hin- Rückfahrt Erwachsene", kategorie: "einzelperson", personen: 1 },
  { key: "ek", label: "Einfache Fahrt Kind", kategorie: "einzelperson", personen: 1 },
  { key: "rk", label: "Hin- Rückfahrt Kind", kategorie: "einzelperson", personen: 1 },
  { key: "ef", label: "Einfache Fahrt Familie", kategorie: "familien", personen: 4 },
  { key: "rf", label: "Hin- Rückfahrt Familie", kategorie: "familien", personen: 4 }
];

// Nur an der Kasse Elmstein zusätzlich verfügbar: einfache Fahrt in
// Rückrichtung (Elmstein -> Neustadt), eigene Ticketart mit eigenem Preis.
const ELMSTEIN_TICKET_TYPES = [
  { key: "ena", label: "Einfache Fahrt Elmstein-Neustadt Erwachsene", kategorie: "einzelperson", personen: 1 },
  { key: "enk", label: "Einfache Fahrt Elmstein-Neustadt Kind", kategorie: "einzelperson", personen: 1 },
  { key: "enf", label: "Einfache Fahrt Elmstein-Neustadt Familie", kategorie: "familien", personen: 4 }
];

// Gruppenfahrkarten: kein fortlaufender Ticketbestand (keine von-/bis-Nr.), freier
// Einzelpreis je Verkauf statt Preis aus dem Preise-Tab. Zählen als Kategorie
// "gruppen" in der Fahrgastzählapp (wie die dortige manuelle Gruppen-Zählung).
// Werden in dieselbe "verkaeufe"-Collection geschrieben wie normale Tickets
// (eigene Schlüssel "ge"/"gk"), tauchen aber bewusst NICHT im Fahrkarten-Bestand
// (von-/bis-Nr.) des Verkaufsberichts auf.
const GRUPPEN_TICKET_TYPES = [
  { key: "ge", label: "Gruppe Erwachsene", kategorie: "gruppen", personen: 1 },
  { key: "gk", label: "Gruppe Kind", kategorie: "gruppen", personen: 1 }
];

// Sonstige Artikel (Merchandise): fester Preis wie ein Ticket, aber ohne
// fortlaufenden Ticketbestand und ohne Fahrgastzählung (kategorie: null).
const ARTIKEL_TYPES = [
  { key: "auf", label: "Aufkleber/Postkarte", kategorie: null, personen: 0 }
];

// Welche Ticketarten an der aktuellen Kasse angeboten werden — Elmstein hat
// zusätzlich die Rückrichtungs-Tickets nach Neustadt.
function aktiveTicketTypes() {
  return (session && session.standort === "elmstein") ? TICKET_TYPES.concat(ELMSTEIN_TICKET_TYPES) : TICKET_TYPES;
}

// Gutschein-Arten: "preisTicket" verweist auf den TICKET_TYPES-Schlüssel, dessen
// Preis den Gutscheinwert bestimmt (Familien-Gutschein = Preis Hin- Rückfahrt
// Familie, Einzelperson-Gutschein = Preis Hin- Rückfahrt Erwachsene).
const GUTSCHEIN_TYPES = [
  { key: "familie", label: "Familien-Gutschein", preisTicket: "rf" },
  { key: "einzelperson", label: "Einzelperson-Gutschein", preisTicket: "ra" }
];

function todayISO() {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit"
  });
  return fmt.format(new Date());
}
function formatDateDE(iso) {
  if (!iso) return "–";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}
function formatTimeDE(ts) {
  if (!ts) return "";
  const date = ts.toDate ? ts.toDate() : new Date();
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).format(date);
}
function euro(cents) {
  return (cents / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}
// Alle Beträge werden intern als ganze Cent (Integer) gerechnet, um Rundungsfehler zu vermeiden.
function toCents(str) {
  if (str == null) return 0;
  const norm = String(str).replace(/\s|€/g, "").replace(",", ".");
  const val = parseFloat(norm);
  if (isNaN(val)) return 0;
  return Math.round(val * 100);
}
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
}

// ---------------------------------------------------------
// DOM-Referenzen
// ---------------------------------------------------------
// Fehlt ein Element (z. B. weil index.html noch veraltet ist), liefert el() ein unsichtbares
// Ersatzelement, damit die App weiterläuft statt mit einem Skriptfehler abzubrechen.
const el = (id) => {
  const e = document.getElementById(id);
  if (e) return e;
  console.warn("Element fehlt in index.html:", id);
  return document.createElement("div");
};

const setupScreen = el("setup");
const loginScreen = el("login");
const loginEmail = el("loginEmail");
const loginPassword = el("loginPassword");
const loginBtn = el("loginBtn");
const loginError = el("loginError");
const warteFreigabeScreen = el("warteFreigabe");
const warteFreigabeEmail = el("warteFreigabeEmail");
const warteFreigabeAbmelden = el("warteFreigabeAbmelden");
const logoutBtn = el("logoutBtn");
const appScreen = el("app");
const fahrtagInput = el("fahrtag");
const fahrtagManuellField = el("fahrtagManuellField");
const fahrtManuellBtn = el("fahrtManuellBtn");
const fahrtListField = el("fahrtListField");
const fahrtListEl = el("fahrtList");
const fahrtListLabel = el("fahrtListLabel");
const rolleGroup = el("rolleGroup");
const standortGroup = el("standortGroup");
const kasseInput = el("kasseInput");
const startBtn = el("startBtn");
const setupInfo = el("setupInfo");
const setupError = el("setupError");

const fahrtagLabel = el("fahrtagLabel");
const standortLabel = el("standortLabel");
const kasseLabel = el("kasseLabel");
const changeSessionBtn = el("changeSession");
const connStatus = el("connStatus");
const viewToggle = el("viewToggle");

const tabbar = el("tabbar");
const zahlweiseField = el("zahlweiseField");
const zahlweiseGroup = el("zahlweiseGroup");
const barBereich = el("barBereich");
const karteBereich = el("karteBereich");
const karteBetragValue = el("karteBetragValue");

// Verkauf
const saleListEl = el("saleList");
const saleTotalEl = el("saleTotal");
const gruppenListEl = el("gruppenList");
const gruppenSummeVerkaufEl = el("gruppenSummeVerkauf");
const artikelListEl = el("artikelList");
const artikelSummeVerkaufEl = el("artikelSummeVerkauf");
const gutscheinListEl = el("gutscheinList");
const gutscheinAbzugEl = el("gutscheinAbzug");
const zuZahlenEl = el("zuZahlen");
const rgGegebenBtn = el("rgGegebenBtn");
const rgSchnellwahl = el("rgSchnellwahl");
const rgResult = el("rgResult");
const rgResultLabel = el("rgResultLabel");
const rgResultValue = el("rgResultValue");
const rgReset = el("rgReset");
const rgVerbuchen = el("rgVerbuchen");
const rgVerbuchenHint = el("rgVerbuchenHint");
const stueckelungList = el("stueckelungList");

// Kassenbuch
const anfangsbestandInput = el("anfangsbestandInput");
const anfangsbestandQuelle = el("anfangsbestandQuelle");
const anfangsbestandSpeichern = el("anfangsbestandSpeichern");
const anfangsbestandStueckelnToggle = el("anfangsbestandStueckelnToggle");
const anfangsbestandStueckelungGrid = el("anfangsbestandStueckelungGrid");
const kbAnfang = el("kbAnfang");
const kbEin = el("kbEin");
const kbEinArtikel = el("kbEinArtikel");
const kbAus = el("kbAus");
const kbTotal = el("kbTotal");
const kbKarteSumme = el("kbKarteSumme");
const kbEinzahlungBtn = el("kbEinzahlungBtn");
const kbAuszahlungBtn = el("kbAuszahlungBtn");
const kbList = el("kbList");
const endbestandStueckelungGrid = el("endbestandStueckelungGrid");
const endbestandGezaehltSumme = el("endbestandGezaehltSumme");
const endbestandSoll = el("endbestandSoll");
const endbestandDiffRow = el("endbestandDiffRow");
const endbestandDiff = el("endbestandDiff");
const endbestandSpeichern = el("endbestandSpeichern");
const endbestandHinweis = el("endbestandHinweis");

// Verkaufsbericht
const berichtQuelle = el("berichtQuelle");
const berichtBody = el("berichtBody");
const berichtGruppen = el("berichtGruppen");
const berichtGruppenAuto = el("berichtGruppenAuto");
const berichtGruppenAutoWert = el("berichtGruppenAutoWert");
const berichtGruppenStandort = el("berichtGruppenStandort");
const berichtGesamt = el("berichtGesamt");
const verkaufTabs = el("verkaufTabs");
const vtabOnline = el("vtabOnline");
const resPanelOnline = el("resPanelOnline");
const resListeOnline = el("resListeOnline");
const schulungBanner = el("schulungBanner");
const tutStartEl = el("tutStart");
const tutBoxEl = el("tutBox");
const berichtKarte = el("berichtKarte");
const berichtOnline = el("berichtOnline");
const berichtOnlineAuto = el("berichtOnlineAuto");
const berichtOnlineAutoWert = el("berichtOnlineAutoWert");
const onlineBlock = el("onlineBlock");
const onlineListEl = el("onlineList");
const onlineSummeEl = el("onlineSumme");
const berichtKarteAuto = el("berichtKarteAuto");
const berichtKarteAutoWert = el("berichtKarteAutoWert");
const berichtGutscheinFamilie = el("berichtGutscheinFamilie");
const berichtGutscheinFamilieBetrag = el("berichtGutscheinFamilieBetrag");
const berichtGutscheinFamilieAuto = el("berichtGutscheinFamilieAuto");
const berichtGutscheinFamilieAutoWert = el("berichtGutscheinFamilieAutoWert");
const berichtGutscheinEinzel = el("berichtGutscheinEinzel");
const berichtGutscheinEinzelBetrag = el("berichtGutscheinEinzelBetrag");
const berichtGutscheinEinzelAuto = el("berichtGutscheinEinzelAuto");
const berichtGutscheinEinzelAutoWert = el("berichtGutscheinEinzelAutoWert");
const berichtSummeEinnahme = el("berichtSummeEinnahme");
const berichtSummeAbzug = el("berichtSummeAbzug");
const berichtBargeld = el("berichtBargeld");
const berichtAppUmsatz = el("berichtAppUmsatz");
const berichtDiffRow = el("berichtDiffRow");
const berichtDiff = el("berichtDiff");
const berichtBemerkung = el("berichtBemerkung");
const berichtSpeichern = el("berichtSpeichern");
const berichtSheetsBtn = el("berichtSheetsBtn");
const berichtCsv = el("berichtCsv");
const berichtHinweis = el("berichtHinweis");

// Preise
const preisEA = el("preisEA");
const preisRA = el("preisRA");
const preisEK = el("preisEK");
const preisRK = el("preisRK");
const preisEF = el("preisEF");
const preisRF = el("preisRF");
const preiseElmsteinGrid = el("preiseElmsteinGrid");
const preisENA = el("preisENA");
const preisENK = el("preisENK");
const preisENF = el("preisENF");
const preisAUF = el("preisAUF");
const preiseSpeichern = el("preiseSpeichern");
const preiseHinweis = el("preiseHinweis");
const preiseStandort = el("preiseStandort");

// Numpad
const numpadOverlay = el("numpadOverlay");
const numpadTitle = el("numpadTitle");
const numpadDisplay = el("numpadDisplay");
const numpadGrund = el("numpadGrund");
const numpadOk = el("numpadOk");
const numpadCancel = el("numpadCancel");

const toastEl = el("toast");

const kapazitaetOverlay = el("kapazitaetOverlay");
const kapazitaetText = el("kapazitaetText");
const kapazitaetAbbrechen = el("kapazitaetAbbrechen");
const kapazitaetTrotzdem = el("kapazitaetTrotzdem");
const stornoOverlay = el("stornoOverlay");
const stornoText = el("stornoText");
const stornoAbbrechen = el("stornoAbbrechen");
const stornoBestaetigen = el("stornoBestaetigen");

// ---------------------------------------------------------
// Zustand
// ---------------------------------------------------------
let currentUid = null, istAdminUser = false, istAdminEcht = false, tagGesperrt = false, schnittBisMs = 0;
let session = null; // {fahrtag, kasse, rolle}
let selectedFahrtId = null; // echte Dokument-ID in "fahrten" (z. B. "2026-09-01_sonderzug"), aus der Liste gewählt
let selectedRolle = null; // 'kasse' | 'beide' | 'karte'
let selectedStandort = null; // 'neustadt' | 'lambrecht' | 'elmstein'
let manuellerModus = false;
let setupInitialized = false;
let fahrtenListe = []; // aus der Fahrgastzählapp geladene Fahrten
let fahrtRef = null, kassenbuchRef = null, berichtRef = null;
let unsubKassenbuch = null, unsubBuchungen = null, unsubFahrt = null, unsubBericht = null, unsubPreise = null, unsubVerkaeufe = null;

let preise = { ea: 0, ra: 0, ek: 0, rk: 0, ef: 0, rf: 0 }; // in Cent, je Ticketart
let verkaeufeSums = {}; // Ticketart-Schlüssel -> { anzahl, umsatz(Cent) }, aus den heutigen Verkäufen dieser Fahrt
let artikelBarUmsatz = 0; // bar bezahlter Umsatz aus Artikeln (z. B. Aufkleber/Postkarte), für die Kassenbuch-Aufteilung
let ticketBestand = {}; // Ticketart-Schlüssel -> { anfang, ende } (fortlaufende Fahrkartennummern, gemeinsam pro Fahrtag)
let kassenbuchAnfangCents = 0;
let buchungenListe = [];
let anfangsbestandCounts = {}; // { "<cents>": Anzahl } – Stückelung des Anfangsbestands
let endbestandCounts = {}; // { "<cents>": Anzahl } – Stückelung des gezählten Endbestands

let saleQty = {}; // Ticketart-Schlüssel -> Anzahl im aktuellen (noch nicht abgeschlossenen) Verkauf
let gutscheinQty = { familie: 0, einzelperson: 0 }; // eingelöste Gutscheine im aktuellen Verkauf
let famKinder = {};       // Familienkarten: Kinder insgesamt je Kartenart ("s_rf" = Verkauf, "o_rf" = Online); Standard 2 je Karte
let onlineQty = {};       // pretix-Online-Tickets (bereits bezahlt) im aktuellen Verkauf, nur Neustadt
let resModus = "gruppe";  // "gruppe" | "online": wie die gewählte Reservierung abgehakt wird
let onlineSumCents = 0;   // Wert aller heute ausgegebenen Online-Tickets (Kassenpreise)
let gruppenQty = { ge: 0, gk: 0 }; // Anzahl Gruppenfahrkarten im aktuellen Verkauf
let gruppenPreis = { ge: 0, gk: 0 }; // freier Einzelpreis (Cent) im aktuellen Verkauf, nicht aus dem Preise-Tab
let artikelQty = { auf: 0 }; // Anzahl sonstiger Artikel (z. B. Aufkleber/Postkarte) im aktuellen Verkauf
let unsubGutscheine = null;
let gutscheineSums = { familie: 0, einzelperson: 0 }; // heute eingelöst, in Stück (alle Kassen)
let rgGegebenCents = 0;
let zahlweise = "bar"; // "bar" | "karte"

let numpadMode = null; // 'gegeben' | 'einzahlung' | 'auszahlung'
let numpadValue = "";
let numpadTargetField = null;

// ===========================================================
// LOGIN / FREIGABE
// ===========================================================
function showOnly(screen) {
  [loginScreen, warteFreigabeScreen, setupScreen, appScreen].forEach((s) => s.classList.add("hidden"));
  screen.classList.remove("hidden");
}

async function handleAuthState(user) {
  if (!user) {
    showOnly(loginScreen);
    return;
  }
  loginBtn.disabled = false;
  loginBtn.textContent = "Anmelden";
  try {
    const benutzerSnap = await getDoc(doc(db, "benutzer", user.uid));
    const freigegeben = benutzerSnap.exists() && benutzerSnap.data().freigegeben === true;
    if (!freigegeben) {
      warteFreigabeEmail.textContent = user.email || "";
      showOnly(warteFreigabeScreen);
      return;
    }
    currentUid = user.uid;
    try { istAdminEcht = (await getDoc(doc(db, "admins", user.uid))).exists(); } catch (e) { istAdminEcht = false; }
    istAdminUser = istAdminEcht;
    aktualisiereAnsichtBtn();
    showOnly(setupScreen);
    initSetupScreen();
  } catch (err) {
    loginError.textContent = "Fehler beim Prüfen der Freischaltung: " + err.message;
    showOnly(loginScreen);
  }
}

loginBtn.addEventListener("click", async () => {
  loginError.textContent = "";
  const email = loginEmail.value.trim();
  const password = loginPassword.value;
  if (!email || !password) { loginError.textContent = "Bitte E-Mail und Passwort eingeben."; return; }
  loginBtn.disabled = true;
  loginBtn.textContent = "Melde an…";
  try {
    await signInWithEmailAndPassword(auth, email, password);
    // handleAuthState übernimmt danach automatisch (onAuthStateChanged)
  } catch (err) {
    loginBtn.disabled = false;
    loginBtn.textContent = "Anmelden";
    loginError.textContent = err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" || err.code === "auth/user-not-found"
      ? "E-Mail oder Passwort ist falsch."
      : "Fehler: " + err.message;
  }
});

async function logout() {
  try { await signOut(auth); } catch (err) { /* ignore */ }
}
warteFreigabeAbmelden.addEventListener("click", logout);

// ===========================================================
// SETUP SCREEN
// ===========================================================
function initSetupScreen() {
  ladeSetupName();
  if (setupInitialized) { loadFahrtenListe(); updateStartButtonState(); return; }
  setupInitialized = true;
  fahrtagInput.value = todayISO();

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch (e) { /* ignore */ }
  if (saved?.kasse) kasseInput.value = saved.kasse;
  if (saved?.rolle) selectRolle(saved.rolle);
  if (saved?.standort) selectStandort(basisStandort(saved.standort));

  rolleGroup.querySelectorAll(".toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectRolle(btn.dataset.rolle));
  });
  standortGroup.querySelectorAll(".toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectStandort(btn.dataset.standort));
  });

  fahrtManuellBtn.addEventListener("click", () => {
    manuellerModus = !manuellerModus;
    fahrtagManuellField.classList.toggle("hidden", !manuellerModus);
    fahrtManuellBtn.textContent = manuellerModus ? "Fahrt stattdessen aus der Liste wählen" : "Fahrtag stattdessen manuell eingeben";
    if (manuellerModus) selectedFahrtId = null;
    renderFahrtList();
    updateStartButtonState();
  });
  fahrtagInput.addEventListener("change", updateStartButtonState);

  startBtn.addEventListener("click", startSession);
  loadFahrtenListe();
  updateStartButtonState();
}

function tagVersetzt(iso, tage) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + tage)).toISOString().slice(0, 10);
}

// Welche Züge werden an welchem Standort kassiert? (Sonderzug: laut Fahrt-Feld "standorte", Schulung: alle)
const ZUEGE_JE_STANDORT = { neustadt: ["d3"], lambrecht: ["d3", "d5"], elmstein: ["d4", "d6"] };
function zugErlaubt(f) {
  const erlaubt = ZUEGE_JE_STANDORT[selectedStandort];
  if (!erlaubt || selectedStandort === "schulung") return true;
  // Sonderzug: im Dienstplan beim Anlegen festgelegte Standorte (ohne Angabe: überall)
  if (f.zug === "sonderzug") return !Array.isArray(f.standorte) || f.standorte.includes(selectedStandort);
  return !f.zug || erlaubt.includes(f.zug);
}

async function loadFahrtenListe() {
  fahrtListEl.innerHTML = '<li class="activity-empty">Lade Fahrten…</li>';
  try {
    await authReady;
    // immer: der letzte Fahrtag (vor heute), heute und der nächste Fahrtag (nach heute)
    const heute = berlinHeute();
    if (selectedStandort === "schulung") {
      // Übungsfahrten des Fahrgastzählers (Schulung) – alle, jüngste zuerst, damit die Übungsfahrt von heute oben steht
      const alle = await getDocs(query(collection(db, SCHULUNG_FAHRTEN), orderBy("fahrtag", "desc"), limit(15)));
      fahrtenListe = alle.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((x, y) => y.fahrtag.localeCompare(x.fahrtag) || (x.zug || "").localeCompare(y.zug || ""));
      renderFahrtList();
      updateStartButtonState();
      return;
    }
    const [vorher, nachher, jetzt] = await Promise.all([
      getDocs(query(collection(db, "fahrten"), where("fahrtag", "<", heute), orderBy("fahrtag", "desc"), limit(12))),
      getDocs(query(collection(db, "fahrten"), where("fahrtag", ">", heute), orderBy("fahrtag", "asc"), limit(12))),
      getDocs(query(collection(db, "fahrten"), where("fahrtag", "==", heute)))
    ]);
    const nurErsterTag = (snap) => {
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      return docs.filter((f) => f.fahrtag === docs[0].fahrtag);
    };
    fahrtenListe = [...nurErsterTag(vorher), ...jetzt.docs.map((d) => ({ id: d.id, ...d.data() })), ...nurErsterTag(nachher)]
      .sort((a, b) => a.fahrtag.localeCompare(b.fahrtag) || (a.zug || "").localeCompare(b.zug || ""));
    if (!selectedFahrtId) {
      const heutige = fahrtenListe.filter((f) => f.fahrtag === heute && zugErlaubt(f));
      if (heutige.length === 1) selectedFahrtId = heutige[0].id;
    }
    renderFahrtList();
    updateStartButtonState();
  } catch (err) {
    console.error("[Kassenapp] Fehler beim Laden der Fahrten:", err);
    fahrtListEl.innerHTML = `<li class="activity-empty">Fahrten konnten nicht geladen werden: ${escapeHtml(err.message)}</li>`;
  }
}

function renderFahrtList() {
  if (manuellerModus && selectedStandort !== "schulung") { fahrtListField.classList.add("hidden"); return; }
  fahrtListField.classList.remove("hidden");
  const istSchul = selectedStandort === "schulung";
  fahrtListLabel.textContent = istSchul ? "Übungsfahrt (aus dem Fahrgastzähler im Schulungsmodus)" : "Fahrtag und Zug (aus der Fahrgastzählapp)";
  fahrtManuellBtn.classList.toggle("hidden", istSchul);
  const sichtbar = fahrtenListe.filter(zugErlaubt);
  if (selectedFahrtId && !sichtbar.some((f) => f.id === selectedFahrtId) && fahrtenListe.some((f) => f.id === selectedFahrtId)) selectedFahrtId = null;
  if (!sichtbar.length) {
    if (istSchul) {
      fahrtListEl.innerHTML = `<li class="activity-empty">Noch keine Übungsfahrt. Im Fahrgastzähler im Schulungsmodus eine Fahrt anlegen (z. B. D3) – oder ganz ohne Verbindung üben: einfach „Kasse öffnen".</li>`;
      return;
    }
    if (fahrtenListe.length) { fahrtListEl.innerHTML = `<li class="activity-empty">Für diesen Standort ist keine passende Fahrt angelegt (Neustadt: D3 · Lambrecht: D3, D5 · Elmstein: D4, D6).</li>`; return; }
    fahrtListEl.innerHTML = `<li class="activity-empty">Noch keine Fahrt in der Fahrgastzählapp angelegt. Andere Tage über „Fahrtag stattdessen manuell eingeben".</li>`;
    return;
  }
  const heute = berlinHeute();
  const tagLabel = (t) => istSchul ? "" : t === heute ? "Heute" : t < heute ? "Letzte Fahrt" : "Nächste Fahrt";
  // Nach Fahrtag gruppieren; je Tag einzeln wählbare Züge ("Für welchen Zug kassierst du?")
  const gruppen = [];
  sichtbar.forEach((f) => {
    let g = gruppen[gruppen.length - 1];
    if (!g || g.tag !== f.fahrtag) { g = { tag: f.fahrtag, fahrten: [] }; gruppen.push(g); }
    g.fahrten.push(f);
  });
  fahrtListEl.innerHTML = gruppen.map((g) => {
    const label = tagLabel(g.tag);
    const mehrere = g.fahrten.length > 1;
    const kopf = `<li class="fahrt-tag"><strong>${label ? label + " · " : ""}${dpWochentag(g.tag).slice(0, 2)}., ${formatDateDE(g.tag)}</strong>${mehrere ? ` <span>Für welchen Zug kassierst du?</span>` : ""}</li>`;
    const knoepfe = g.fahrten.map((f) => {
      const anzahl = (f.einzelperson || 0) + (f.familien || 0) + (f.gruppen || 0);
      const zug = f.zug ? (DP_ZUG_NAME[f.zug] || f.zug) : "Zug";
      return `<li>
      <button type="button" class="fahrt-btn ${f.id === selectedFahrtId ? "active" : ""}" data-id="${f.id}">
        <span>🚂 ${escapeHtml(zug)}</span>
        <span class="fahrt-sub">${anzahl} Fahrgäste bisher</span>
      </button>
    </li>`;
    }).join("");
    return kopf + knoepfe;
  }).join("");
  fahrtListEl.querySelectorAll(".fahrt-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedFahrtId = (istSchul && selectedFahrtId === btn.dataset.id) ? null : btn.dataset.id; // Schulung: nochmal tippen = ohne Verbindung üben
      renderFahrtList();
      updateStartButtonState();
    });
  });
}

function selectRolle(rolle) {
  selectedRolle = rolle;
  rolleGroup.querySelectorAll(".toggle-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.rolle === rolle);
  });
  updateStartButtonState();
}

let selectedStandortVorher = null;
function selectStandort(standort) {
  selectedStandort = standort;
  const warSchulung = basisStandort(selectedStandortVorher) === "schulung";
  selectedStandortVorher = standort;
  fahrtListField.classList.toggle("hidden", manuellerModus && standort !== "schulung");
  const listeNeu = (standort === "schulung") !== warSchulung;
  if (listeNeu) { selectedFahrtId = null; fahrtenListe = []; loadFahrtenListe(); } // Liste wechselt zwischen echten und Übungsfahrten
  standortGroup.querySelectorAll(".toggle-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.standort === standort);
  });
  if (!listeNeu) renderFahrtList();
  updateStartButtonState();
}

function updateStartButtonState() {
  const hasFahrtag = selectedStandort === "schulung" || (manuellerModus ? !!fahrtagInput.value : !!selectedFahrtId);
  startBtn.disabled = !(hasFahrtag && selectedRolle && selectedStandort);
}

function showSetupError(msg) { setupError.textContent = msg; }
function showSetupInfo(msg) { setupInfo.textContent = msg; }

async function startSession() {
  showSetupError(""); showSetupInfo("");

  let fahrtag, fahrtId;
  if (selectedStandort === "schulung") {
    // Schulung: mit gewählter Übungsfahrt des Fahrgastzählers verbinden, sonst rein lokal üben
    const uebung = fahrtenListe.find((f) => f.id === selectedFahrtId);
    fahrtag = uebung ? uebung.fahrtag : berlinHeute();
    fahrtId = uebung ? uebung.id : null;
  } else if (manuellerModus) {
    fahrtag = fahrtagInput.value;
    fahrtId = null; // echte "fahrten"-Dokument-ID unbekannt -> keine automatische Zählung möglich
  } else {
    const gewaehlt = fahrtenListe.find((f) => f.id === selectedFahrtId);
    fahrtag = gewaehlt?.fahrtag;
    fahrtId = gewaehlt?.id || null;
  }
  const kasse = kasseInput.value.trim() || "Kasse";

  if (!fahrtag) { showSetupError("Bitte einen Fahrtag wählen."); return; }
  if (!selectedRolle) { showSetupError("Bitte eine Rolle wählen."); return; }
  if (!selectedStandort) { showSetupError("Bitte einen Standort wählen."); return; }

  startBtn.disabled = true;
  startBtn.textContent = "Verbinde…";

  try {
    await authReady;
    session = { fahrtag, fahrtId, kasse, rolle: selectedRolle, standort: selectedStandort === "schulung" ? schulungId() : selectedStandort };
    localStorage.setItem(LS_KEY, JSON.stringify(session));
    enterApp();
  } catch (err) {
    showSetupError("Fehler: " + err.message);
  } finally {
    startBtn.disabled = false;
    startBtn.textContent = "Kasse öffnen";
  }
}

// ===========================================================
// APP SCREEN
// ===========================================================
// Zugname der Sitzung (aus der Fahrt-ID "YYYY-MM-DD_zug"), z. B. " · D3"
function sessionZugText() {
  const namen = { d3: "D3", d4: "D4", d5: "D5", d6: "D6", sonderzug: "Sonderzug" };
  const z = session && session.fahrtId ? namen[String(session.fahrtId).split("_").pop()] : "";
  return z ? " · " + z : "";
}

function enterApp() {
  document.body.classList.remove("dp-only");
  changeSessionBtn.textContent = "Kasse wechseln";
  setupScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");

  fahrtagLabel.textContent = formatDateDE(session.fahrtag) + sessionZugText();
  standortLabel.textContent = STANDORT_LABEL[session.standort] || session.standort;
  kasseLabel.textContent = session.kasse;
  berichtGruppenStandort.textContent = STANDORT_LABEL[session.standort] || session.standort;
  preiseStandort.textContent = STANDORT_LABEL[session.standort] || session.standort;

  tutBeenden();
  tutStartEl.classList.toggle("hidden", !istSchulung());
  schulungBanner.classList.toggle("hidden", !istSchulung());
  el("schulungKennung").textContent = istSchulung() ? "(Übung " + session.standort.slice(8) + ")" : "";
  appScreen.classList.toggle("schulung-modus", istSchulung());
  setVtab("fahrkarten");
  applyRolleZuUI();

  const docId = `${session.fahrtag}_${session.standort}`; // Kassenbuch/Bericht/Verkäufe/Gutscheine: eigenes Buch je Fahrtag UND Standort
  fahrtRef = session.fahrtId ? doc(db, fahrtenColFuer(istSchulung()), session.fahrtId) : null;
  kassenbuchRef = doc(db, "kassenbuch", docId);
  berichtRef = doc(db, "berichte", docId);

  subscribePreise();
  subscribeFahrt();
  subscribeKassenbuch();
  subscribeBuchungen();
  subscribeBericht();
  subscribeVerkaeufe();
  subscribeGutscheine();
  starteSicherheitsFunktionen();
  starteDienstplan();
  renderSaleList();
  updateRgDisplay();
}

// Blendet Tabs ein/aus je nach gewählter Rolle und aktiviert den passenden
// Start-Tab. Tabs ohne data-rollen-Attribut sind für alle Rollen sichtbar.
function applyRolleZuUI() {
  const rolle = session.rolle;
  let ersterSichtbarerTab = null;
  tabbar.querySelectorAll(".tab-btn").forEach((btn) => {
    const erlaubt = btn.dataset.rollen ? btn.dataset.rollen.split(",").includes(rolle) : true;
    btn.classList.toggle("hidden", !erlaubt);
    if (erlaubt && !ersterSichtbarerTab) ersterSichtbarerTab = btn;
  });
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  tabbar.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  if (ersterSichtbarerTab) {
    ersterSichtbarerTab.classList.add("active");
    el("tab-" + ersterSichtbarerTab.dataset.tab).classList.add("active");
  }

  // Zahlweise-Umschalter im Verkauf-Tab nur bei Rolle "beide" anzeigen –
  // bei "kasse" fest auf Bar, bei "karte" fest auf Karte.
  zahlweiseField.classList.toggle("hidden", rolle !== "beide");
  setZahlweise(rolle === "karte" ? "karte" : "bar");
}

function leaveApp() {
  tutBeenden();
  document.body.classList.remove("dp-only");
  changeSessionBtn.textContent = "Kasse wechseln";
  stoppeDienstplan();
  stoppeSicherheitsFunktionen();
  [unsubKassenbuch, unsubBuchungen, unsubFahrt, unsubBericht, unsubPreise, unsubVerkaeufe, unsubGutscheine].forEach((u) => u && u());
  appScreen.classList.add("hidden");
  setupScreen.classList.remove("hidden");
  showSetupError(""); showSetupInfo("");
  fahrtagInput.value = session?.fahrtag || todayISO();
  if (session?.fahrtId) { selectedFahrtId = session.fahrtId; renderFahrtList(); updateStartButtonState(); }
  if (session?.rolle) selectRolle(session.rolle);
  if (session?.standort) selectStandort(basisStandort(session.standort));
  kasseInput.value = session?.kasse || "";
}

function setConnStatus(state) {
  connStatus.className = "conn-status conn-" + state;
  connStatus.textContent = state === "online" ? "live verbunden" : state === "offline" ? "keine Verbindung" : "verbinde…";
}

// ---------------------------------------------------------
// Tabs
// ---------------------------------------------------------
tabbar.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab-btn");
  if (!btn) return;
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + btn.dataset.tab));
});

// ===========================================================
// PREISE (Einstellungen)
// ===========================================================
function subscribePreise() {
  const ref = doc(db, "einstellungen", `preise-${istSchulung() ? "neustadt" : session.standort}`); // Schulung nutzt die Neustädter Preise (nur lesen)
  preiseElmsteinGrid.classList.toggle("hidden", session.standort !== "elmstein");
  unsubPreise = onSnapshot(ref, (snap) => {
    if (snap.exists()) {
      const d = snap.data();
      preise = {
        ea: d.ea || 0, ra: d.ra || 0,
        ek: d.ek || 0, rk: d.rk || 0,
        ef: d.ef || 0, rf: d.rf || 0,
        ena: d.ena || 0, enk: d.enk || 0, enf: d.enf || 0,
        auf: d.auf || 0
      };
    } else {
      preise = { ea: 0, ra: 0, ek: 0, rk: 0, ef: 0, rf: 0, ena: 0, enk: 0, enf: 0, auf: 0 };
    }
    preisEA.value = (preise.ea / 100).toFixed(2).replace(".", ",");
    preisRA.value = (preise.ra / 100).toFixed(2).replace(".", ",");
    preisEK.value = (preise.ek / 100).toFixed(2).replace(".", ",");
    preisRK.value = (preise.rk / 100).toFixed(2).replace(".", ",");
    preisEF.value = (preise.ef / 100).toFixed(2).replace(".", ",");
    preisRF.value = (preise.rf / 100).toFixed(2).replace(".", ",");
    preisAUF.value = (preise.auf / 100).toFixed(2).replace(".", ",");
    if (session.standort === "elmstein") {
      preisENA.value = (preise.ena / 100).toFixed(2).replace(".", ",");
      preisENK.value = (preise.enk / 100).toFixed(2).replace(".", ",");
      preisENF.value = (preise.enf / 100).toFixed(2).replace(".", ",");
    }
    renderSaleList();
    updateRgDisplay();
    renderBericht();
  }, (err) => showToast("Fehler beim Laden der Preise: " + err.message));
}

preiseSpeichern.addEventListener("click", async () => {
  if (istSchulung()) { preiseHinweis.textContent = "Im Schulungsmodus lassen sich keine Preise ändern (es gelten die Preise von Neustadt)."; return; }
  const neu = {
    ea: toCents(preisEA.value), ra: toCents(preisRA.value),
    ek: toCents(preisEK.value), rk: toCents(preisRK.value),
    ef: toCents(preisEF.value), rf: toCents(preisRF.value),
    auf: toCents(preisAUF.value)
  };
  if (session.standort === "elmstein") {
    neu.ena = toCents(preisENA.value);
    neu.enk = toCents(preisENK.value);
    neu.enf = toCents(preisENF.value);
  }
  try {
    await setDoc(doc(db, "einstellungen", `preise-${session.standort}`), { ...neu, aktualisiert: serverTimestamp() }, { merge: true });
    preiseHinweis.textContent = `Preise gespeichert – gelten sofort für alle Kassen in ${STANDORT_LABEL[session.standort] || session.standort}.`;
    setTimeout(() => { preiseHinweis.textContent = ""; }, 4000);
  } catch (err) {
    preiseHinweis.textContent = err.code === "permission-denied"
      ? "Preise ändern dürfen laut Regeln nur Admin-Konten (nicht jedes Bearbeiter-Konto)."
      : "Fehler: " + err.message;
  }
});

// ===========================================================
// VERKAUF (Ticketauswahl, Rückgeld, Kauf abschließen)
// ===========================================================
function saleTotalCents() {
  return aktiveTicketTypes().reduce((sum, t) => sum + (saleQty[t.key] || 0) * (preise[t.key] || 0), 0);
}

function gruppenTotalCents() {
  return GRUPPEN_TICKET_TYPES.reduce((sum, g) => sum + (gruppenQty[g.key] || 0) * (gruppenPreis[g.key] || 0), 0);
}

function artikelTotalCents() {
  return ARTIKEL_TYPES.reduce((sum, a) => sum + (artikelQty[a.key] || 0) * (preise[a.key] || 0), 0);
}

function istSchulung() { return !!session && typeof session.standort === "string" && session.standort.startsWith("schulung"); }

// ---- Tabs im Verkauf-Tab: Fahrkarten / Gruppen / Online / Sonstiges / Gutscheine ----
let vtab = "fahrkarten";
function setVtab(name) {
  vtab = name;
  verkaufTabs.querySelectorAll(".vtab").forEach((b) => b.classList.toggle("active", b.dataset.vtab === name));
  document.querySelectorAll("#tab-verkauf .vtab-pane").forEach((p) => p.classList.toggle("hidden", p.dataset.pane !== name));
}
verkaufTabs.addEventListener("click", (e) => {
  const b = e.target.closest(".vtab");
  if (b) setVtab(b.dataset.vtab);
});
function updateVtabBadges() {
  const sum = (o) => Object.values(o).reduce((a, b) => a + (b || 0), 0);
  const werte = {
    fahrkarten: sum(saleQty), gruppen: (gruppenQty.ge || 0) + (gruppenQty.gk || 0),
    online: onlineAktiv() ? sum(onlineQty) : 0, sonstiges: artikelQty.auf || 0, gutscheine: sum(gutscheinQty)
  };
  Object.entries(werte).forEach(([k, n]) => {
    const badge = verkaufTabs.querySelector(`.vtab[data-vtab="${k}"] .vtab-badge`);
    if (!badge) return;
    badge.textContent = n;
    badge.classList.toggle("hidden", !n);
  });
}

// Familienkarte = 2 Erwachsene + 2 oder 3 Kinder (1 Kind zählt wie 2). famKinder["s_rf"] = Anzahl der Karten mit 3 Kindern.
function famDrei(prefix, key, qty) {
  const v = famKinder[prefix + "_" + key];
  return Math.min(qty, Math.max(0, Number.isInteger(v) ? v : 0));
}
function famKinderFuer(prefix, key, qty) { return 2 * qty + famDrei(prefix, key, qty); } // Kinder insgesamt
function personenFuer(prefix, p) {
  return p.kategorie === "familien" ? 2 * p.anzahl + famKinderFuer(prefix, p.key, p.anzahl) : p.anzahl * (p.personen || 1);
}
function famZeile(prefix, t, qty) {
  if (t.kategorie !== "familien" || !qty) return "";
  const key = prefix + "_" + t.key;
  const drei = famDrei(prefix, t.key, qty);
  return `<span class="sale-price fam-kinder">Kinder:
    <button type="button" class="fam-btn ${drei === 0 ? "active" : ""}" data-fam="${key}" data-kinder="2">2 Kinder</button>
    <button type="button" class="fam-btn ${drei === qty ? "active" : ""}" data-fam="${key}" data-kinder="3">3 Kinder</button>
    ${qty > 1 ? `<span class="fam-mix">davon ${drei}× 3 Kinder
      <button type="button" class="fam-step" data-fam="${key}" data-delta="-1" aria-label="weniger">−</button>
      <button type="button" class="fam-step" data-fam="${key}" data-delta="1" aria-label="mehr">+</button></span>` : ""}
    <small>(1 Kind zählt wie 2 · ${2 * qty + famKinderFuer(prefix, t.key, qty)} Personen)</small></span>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest(".fam-btn, .fam-step");
  if (!b) return;
  const [prefix, ...rest] = b.dataset.fam.split("_");
  const key = rest.join("_");
  const qty = (prefix === "o" ? onlineQty : saleQty)[key] || 0;
  if (b.classList.contains("fam-btn")) famKinder[b.dataset.fam] = b.dataset.kinder === "3" ? qty : 0;
  else famKinder[b.dataset.fam] = Math.min(qty, Math.max(0, famDrei(prefix, key, qty) + Number(b.dataset.delta)));
  renderSaleList();
  updateRgDisplay();
});

function onlineAktiv() { return !!session && (session.standort === "neustadt" || istSchulung()); }
function onlineTotalCents() {
  if (!onlineAktiv()) return 0;
  return TICKET_TYPES.reduce((sum, t) => sum + (onlineQty[t.key] || 0) * (preise[t.key] || 0), 0);
}

function renderOnlineList() {
  vtabOnline.classList.toggle("hidden", !onlineAktiv());
  if (!onlineAktiv() && vtab === "online") setVtab("fahrkarten");
  onlineBlock.classList.toggle("hidden", !onlineAktiv());
  if (!onlineAktiv()) return;
  onlineListEl.innerHTML = TICKET_TYPES.map((t) => {
    const qty = onlineQty[t.key] || 0;
    return `<li class="sale-row">
      <div><span class="sale-name">${t.label}</span><span class="sale-price">${euro(preise[t.key] || 0)} Kassenpreis</span>${famZeile("o", t, qty)}</div>
      <div class="sale-stepper">
        <button type="button" class="sale-step-btn" data-action="minus" data-key="${t.key}" aria-label="weniger ${t.label}">−</button>
        <input type="text" inputmode="numeric" class="sale-qty" data-key="${t.key}" value="${qty}">
        <button type="button" class="sale-step-btn" data-action="plus" data-key="${t.key}" aria-label="mehr ${t.label}">+</button>
      </div>
      <span class="sale-subtotal">${euro(qty * (preise[t.key] || 0))}</span>
    </li>`;
  }).join("");
  onlineListEl.querySelectorAll(".sale-step-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      onlineQty[key] = Math.max(0, (onlineQty[key] || 0) + (btn.dataset.action === "plus" ? 1 : -1));
      renderOnlineList(); updateRgDisplay();
    });
  });
  onlineListEl.querySelectorAll(".sale-qty").forEach((input) => {
    input.addEventListener("change", () => {
      onlineQty[input.dataset.key] = Math.max(0, parseInt(input.value, 10) || 0);
      renderOnlineList(); updateRgDisplay();
    });
  });
  onlineSummeEl.textContent = euro(onlineTotalCents());
}

function gutscheinPreis(key) {
  const g = GUTSCHEIN_TYPES.find((x) => x.key === key);
  return g ? (preise[g.preisTicket] || 0) : 0;
}

function gutscheinAbzugCents() {
  return GUTSCHEIN_TYPES.reduce((sum, g) => sum + (gutscheinQty[g.key] || 0) * gutscheinPreis(g.key), 0);
}

function zuZahlenCents() {
  return Math.max(0, saleTotalCents() + gruppenTotalCents() + artikelTotalCents() - gutscheinAbzugCents());
}

function renderSaleList() {
  saleListEl.innerHTML = aktiveTicketTypes().map((t) => {
    const qty = saleQty[t.key] || 0;
    const price = preise[t.key] || 0;
    return `<li class="sale-row">
      <div>
        <span class="sale-name">${t.label}</span>
        <span class="sale-price">${euro(price)} / Ticket</span>
        ${famZeile("s", t, qty)}
      </div>
      <div class="sale-stepper">
        <button type="button" class="sale-step-btn" data-action="minus" data-key="${t.key}" aria-label="weniger ${t.label}">−</button>
        <input type="text" inputmode="numeric" class="sale-qty" data-key="${t.key}" value="${qty}">
        <button type="button" class="sale-step-btn" data-action="plus" data-key="${t.key}" aria-label="mehr ${t.label}">+</button>
      </div>
      <span class="sale-subtotal">${euro(qty * price)}</span>
    </li>`;
  }).join("");

  saleListEl.querySelectorAll(".sale-step-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      const delta = btn.dataset.action === "plus" ? 1 : -1;
      saleQty[key] = Math.max(0, (saleQty[key] || 0) + delta);
      renderSaleList();
      updateRgDisplay();
    });
  });
  saleListEl.querySelectorAll(".sale-qty").forEach((input) => {
    input.addEventListener("change", () => {
      const key = input.dataset.key;
      saleQty[key] = Math.max(0, parseInt(input.value, 10) || 0);
      renderSaleList();
      updateRgDisplay();
    });
  });

  saleTotalEl.textContent = euro(saleTotalCents());
  renderGruppenList();
  renderArtikelList();
  renderGutscheinList();
  renderOnlineList();
}

function renderGruppenList() {
  gruppenListEl.innerHTML = GRUPPEN_TICKET_TYPES.map((g) => {
    const qty = gruppenQty[g.key] || 0;
    const preisCents = gruppenPreis[g.key] || 0;
    return `<li class="sale-row">
      <div>
        <span class="sale-name">${g.label}</span>
        <span class="sale-price">
          <input type="text" inputmode="decimal" class="sale-price-input" data-key="${g.key}"
            value="${preisCents ? (preisCents / 100).toFixed(2).replace(".", ",") : ""}" placeholder="0,00"> € / Person
        </span>
      </div>
      <div class="sale-stepper">
        <button type="button" class="sale-step-btn" data-action="minus" data-key="${g.key}" aria-label="weniger ${g.label}">−</button>
        <input type="text" inputmode="numeric" class="sale-qty" data-key="${g.key}" value="${qty}">
        <button type="button" class="sale-step-btn" data-action="plus" data-key="${g.key}" aria-label="mehr ${g.label}">+</button>
      </div>
      <span class="sale-subtotal">${euro(qty * preisCents)}</span>
    </li>`;
  }).join("");

  gruppenListEl.querySelectorAll(".sale-step-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      const delta = btn.dataset.action === "plus" ? 1 : -1;
      gruppenQty[key] = Math.max(0, (gruppenQty[key] || 0) + delta);
      renderGruppenList();
      updateRgDisplay();
    });
  });
  gruppenListEl.querySelectorAll(".sale-qty").forEach((input) => {
    input.addEventListener("change", () => {
      const key = input.dataset.key;
      gruppenQty[key] = Math.max(0, parseInt(input.value, 10) || 0);
      renderGruppenList();
      updateRgDisplay();
    });
  });
  gruppenListEl.querySelectorAll(".sale-price-input").forEach((input) => {
    input.addEventListener("change", () => {
      const key = input.dataset.key;
      gruppenPreis[key] = toCents(input.value);
      renderGruppenList();
      updateRgDisplay();
    });
  });

  gruppenSummeVerkaufEl.textContent = euro(gruppenTotalCents());
}

function renderArtikelList() {
  artikelListEl.innerHTML = ARTIKEL_TYPES.map((a) => {
    const qty = artikelQty[a.key] || 0;
    const price = preise[a.key] || 0;
    return `<li class="sale-row">
      <div>
        <span class="sale-name">${a.label}</span>
        <span class="sale-price">${euro(price)} / Stück</span>
      </div>
      <div class="sale-stepper">
        <button type="button" class="sale-step-btn" data-action="minus" data-key="${a.key}" aria-label="weniger ${a.label}">−</button>
        <input type="text" inputmode="numeric" class="sale-qty" data-key="${a.key}" value="${qty}">
        <button type="button" class="sale-step-btn" data-action="plus" data-key="${a.key}" aria-label="mehr ${a.label}">+</button>
      </div>
      <span class="sale-subtotal">${euro(qty * price)}</span>
    </li>`;
  }).join("");

  artikelListEl.querySelectorAll(".sale-step-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      const delta = btn.dataset.action === "plus" ? 1 : -1;
      artikelQty[key] = Math.max(0, (artikelQty[key] || 0) + delta);
      renderArtikelList();
      updateRgDisplay();
    });
  });
  artikelListEl.querySelectorAll(".sale-qty").forEach((input) => {
    input.addEventListener("change", () => {
      const key = input.dataset.key;
      artikelQty[key] = Math.max(0, parseInt(input.value, 10) || 0);
      renderArtikelList();
      updateRgDisplay();
    });
  });

  artikelSummeVerkaufEl.textContent = euro(artikelTotalCents());
}

function renderGutscheinList() {
  gutscheinListEl.innerHTML = GUTSCHEIN_TYPES.map((g) => {
    const qty = gutscheinQty[g.key] || 0;
    const price = gutscheinPreis(g.key);
    return `<li class="sale-row">
      <div>
        <span class="sale-name">${g.label}</span>
        <span class="sale-price">${euro(price)} / Stück</span>
      </div>
      <div class="sale-stepper">
        <button type="button" class="sale-step-btn" data-action="minus" data-key="${g.key}" aria-label="weniger ${g.label}">−</button>
        <input type="text" inputmode="numeric" class="sale-qty" data-key="${g.key}" value="${qty}">
        <button type="button" class="sale-step-btn" data-action="plus" data-key="${g.key}" aria-label="mehr ${g.label}">+</button>
      </div>
      <span class="sale-subtotal">${euro(qty * price)}</span>
    </li>`;
  }).join("");

  gutscheinListEl.querySelectorAll(".sale-step-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      const delta = btn.dataset.action === "plus" ? 1 : -1;
      gutscheinQty[key] = Math.max(0, (gutscheinQty[key] || 0) + delta);
      renderGutscheinList();
      updateRgDisplay();
    });
  });
  gutscheinListEl.querySelectorAll(".sale-qty").forEach((input) => {
    input.addEventListener("change", () => {
      const key = input.dataset.key;
      gutscheinQty[key] = Math.max(0, parseInt(input.value, 10) || 0);
      renderGutscheinList();
      updateRgDisplay();
    });
  });

  gutscheinAbzugEl.textContent = "− " + euro(gutscheinAbzugCents());
  zuZahlenEl.textContent = euro(zuZahlenCents());
}

function setZahlweise(neu) {
  zahlweise = neu;
  zahlweiseGroup.querySelectorAll(".toggle-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.zahlweise === neu);
  });
  barBereich.classList.toggle("hidden", neu === "karte");
  karteBereich.classList.toggle("hidden", neu === "bar");
  updateRgDisplay();
}

function updateRgDisplay() {
  updateVtabBadges();
  saleTotalEl.textContent = euro(saleTotalCents());
  gruppenSummeVerkaufEl.textContent = euro(gruppenTotalCents());
  artikelSummeVerkaufEl.textContent = euro(artikelTotalCents());
  gutscheinAbzugEl.textContent = "− " + euro(gutscheinAbzugCents());
  zuZahlenEl.textContent = euro(zuZahlenCents());
  const total = zuZahlenCents();
  const bruttoGesamt = saleTotalCents() + gruppenTotalCents() + artikelTotalCents() + onlineTotalCents();

  if (zahlweise === "karte") {
    karteBetragValue.textContent = euro(total);
    rgVerbuchen.disabled = tagGesperrt || !(bruttoGesamt > 0);
    aktualisiereMobilePayBar();
    return;
  }

  rgGegebenBtn.textContent = euro(rgGegebenCents);
  const diff = rgGegebenCents - total;
  rgResultValue.textContent = euro(Math.abs(diff));
  rgResultLabel.textContent = diff < 0 ? "Fehlbetrag – bitte mehr verlangen" : "Rückgeld";
  rgResult.classList.toggle("rg-negativ", diff < 0);
  rgVerbuchen.disabled = tagGesperrt || !(bruttoGesamt > 0 && diff >= 0);
  aktualisiereMobilePayBar();
  updateStueckelung();
}

function updateStueckelung() {
  const total = zuZahlenCents();
  const diff = rgGegebenCents - total;
  if (total === 0) {
    stueckelungList.innerHTML = '<li class="activity-empty">Tickets auswählen und gegebenen Betrag eingeben.</li>';
    return;
  }
  if (diff <= 0) {
    stueckelungList.innerHTML = '<li class="activity-empty">Kein Rückgeld nötig.</li>';
    return;
  }
  let rest = Math.round(diff); // Cent, ganzzahlig
  const zeilen = [];
  for (const m of MUENZEN) {
    const wertCents = Math.round(m.wert * 100);
    const anzahl = Math.floor(rest / wertCents);
    if (anzahl > 0) {
      zeilen.push(`<li><span class="stueck-label">${m.label}</span><span class="stueck-count">${anzahl}×</span></li>`);
      rest -= anzahl * wertCents;
    }
  }
  stueckelungList.innerHTML = zeilen.join("") || '<li class="activity-empty">Kein Rückgeld nötig.</li>';
}

zahlweiseGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".toggle-btn");
  if (!btn) return;
  setZahlweise(btn.dataset.zahlweise);
});

rgGegebenBtn.addEventListener("click", () => {
  openNumpad("gegeben", "Gegebenen Betrag eingeben", rgGegebenCents);
});
rgSchnellwahl.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  if (chip.dataset.val === "passend") {
    rgGegebenCents = zuZahlenCents(); // inkl. Gruppen, Artikel und abzüglich Gutscheine
  } else {
    rgGegebenCents = Math.round(parseFloat(chip.dataset.val) * 100);
  }
  updateRgDisplay();
});
rgReset.addEventListener("click", () => {
  gewaehlteRes = null; renderResPanel();
  saleQty = {}; gruppenQty = { ge: 0, gk: 0 }; gruppenPreis = { ge: 0, gk: 0 };
  artikelQty = { auf: 0 }; onlineQty = {}; famKinder = {}; setVtab("fahrkarten");
  gutscheinQty = { familie: 0, einzelperson: 0 }; rgGegebenCents = 0;
  rgVerbuchenHint.textContent = "";
  renderSaleList();
  updateRgDisplay();
});

// Zeigt die Sitzplatz-Warnung und liefert per Promise, ob trotzdem fortgefahren werden soll.
function frageSitzplatzWarnung(text) {
  kapazitaetText.textContent = text;
  kapazitaetOverlay.classList.remove("hidden");
  return new Promise((resolve) => {
    function schliessen(ergebnis) {
      kapazitaetOverlay.classList.add("hidden");
      kapazitaetAbbrechen.removeEventListener("click", onAbbrechen);
      kapazitaetTrotzdem.removeEventListener("click", onTrotzdem);
      resolve(ergebnis);
    }
    function onAbbrechen() { schliessen(false); }
    function onTrotzdem() { schliessen(true); }
    kapazitaetAbbrechen.addEventListener("click", onAbbrechen);
    kapazitaetTrotzdem.addEventListener("click", onTrotzdem);
  });
}

function frageStorno(text) {
  stornoText.textContent = text;
  stornoOverlay.classList.remove("hidden");
  return new Promise((resolve) => {
    function schliessen(ergebnis) {
      stornoOverlay.classList.add("hidden");
      stornoAbbrechen.removeEventListener("click", onAbbrechen);
      stornoBestaetigen.removeEventListener("click", onBestaetigen);
      resolve(ergebnis);
    }
    function onAbbrechen() { schliessen(false); }
    function onBestaetigen() { schliessen(true); }
    stornoAbbrechen.addEventListener("click", onAbbrechen);
    stornoBestaetigen.addEventListener("click", onBestaetigen);
  });
}

// Macht eine Buchung (Verkauf, Ein-/Auszahlung) rückgängig: löscht die dazu
// erfassten Ticketverkäufe/Gutscheine, macht die automatische Fahrgastzählung
// rückgängig (increment mit negativem Wert + Löschen der Zählereignisse) und
// markiert die Kassenbuch-Buchung selbst als storniert (bleibt als Beleg sichtbar,
// zählt aber in keiner Summe mehr mit).
async function stornoBuchung(buchung, btnEl) {
  if (buchung.storniert) return;
  if (!(istAdminUser || (buchung.uid && buchung.uid === currentUid))) { showToast("Du kannst nur eigene Buchungen stornieren."); return; }
  const label = buchung.grund || (buchung.typ === "einzahlung" ? "Einzahlung" : buchung.typ === "auszahlung" ? "Auszahlung" : "Kartenzahlung");
  const bestaetigt = await frageStorno(`"${label}" über ${euro(buchung.betrag || 0)} stornieren? Verkaufte Tickets/Gutscheine und die automatische Fahrgastzählung werden dabei ebenfalls rückgängig gemacht. Das lässt sich nicht rückgängig machen.`);
  if (!bestaetigt) return;

  if (btnEl) { btnEl.disabled = true; btnEl.textContent = "Storniere…"; }
  try {
    const details = buchung.verkaufDetails;
    if (details) {
      const standortDocId = `${session.fahrtag}_${session.standort}`;
      for (const id of details.verkaufEintragIds || []) {
        await deleteDoc(doc(db, "verkaeufe", standortDocId, "eintraege", id)).catch(() => {});
      }
      for (const id of details.gutscheinEintragIds || []) {
        await deleteDoc(doc(db, "gutscheine", standortDocId, "eintraege", id)).catch(() => {});
      }
      if (details.fahrtId && details.kategorieSummen) {
        const fRef = doc(db, fahrtenColFuer(istSchulung()), details.fahrtId);
        try {
          const updates = {};
          Object.entries(details.kategorieSummen).forEach(([kat, anz]) => { updates[kat] = increment(-anz); });
          await updateDoc(fRef, updates);
          for (const id of details.ereignisIds || []) {
            await deleteDoc(doc(fRef, "ereignisse", id)).catch(() => {});
          }
          if (details.reservierung && details.reservierung.daten) {
            await addDoc(collection(fRef, "reservierungen"), details.reservierung.daten); // Gruppe wieder als "angemeldet"
          }
        } catch (fahrtErr) {
          showToast("Buchung storniert, aber Fahrgastzahlen konnten nicht angepasst werden: " + fahrtErr.message);
        }
      }
    }
    await updateDoc(doc(kassenbuchRef, "buchungen", buchung.id), {
      storniert: true, storniertZeit: serverTimestamp(), storniertVon: session.kasse
    });
    protokolliere("storno", `Storno: ${label} über ${euro(buchung.betrag || 0)} (gebucht von ${buchung.kasse || "?"})`, { buchungId: buchung.id, betrag: buchung.betrag || 0 });
    showToast("Storniert.");
    stornoZaehler++; // für das Lern-Tutorial
  } catch (err) {
    showToast("Fehler beim Stornieren: " + err.message);
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = "Stornieren"; }
  }
}

rgVerbuchen.addEventListener("click", async () => {
  const bruttoTotal = saleTotalCents() + gruppenTotalCents() + artikelTotalCents() + onlineTotalCents();
  const zuZahlen = zuZahlenCents();
  const istBar = zahlweise === "bar";
  if (!(bruttoTotal > 0 && (!istBar || rgGegebenCents >= zuZahlen))) return;
  const posten = aktiveTicketTypes().filter((t) => (saleQty[t.key] || 0) > 0).map((t) => ({ ...t, anzahl: saleQty[t.key] }));
  const gruppenPosten = GRUPPEN_TICKET_TYPES.filter((g) => (gruppenQty[g.key] || 0) > 0 && (gruppenPreis[g.key] || 0) > 0)
    .map((g) => ({ ...g, anzahl: gruppenQty[g.key], einzelpreis: gruppenPreis[g.key] }));
  const artikelPosten = ARTIKEL_TYPES.filter((a) => (artikelQty[a.key] || 0) > 0)
    .map((a) => ({ ...a, anzahl: artikelQty[a.key], einzelpreis: preise[a.key] || 0 }));
  const onlinePosten = onlineAktiv() ? TICKET_TYPES.filter((t) => (onlineQty[t.key] || 0) > 0).map((t) => ({ ...t, anzahl: onlineQty[t.key] })) : [];
  if (!posten.length && !gruppenPosten.length && !artikelPosten.length && !onlinePosten.length) return;
  const gutscheinPosten = GUTSCHEIN_TYPES.filter((g) => (gutscheinQty[g.key] || 0) > 0).map((g) => ({ ...g, anzahl: gutscheinQty[g.key], wert: gutscheinQty[g.key] * gutscheinPreis(g.key) }));

  const gewResModus = resModus;
  const gewRes = gewaehlteRes; // Kopie: der Live-Listener setzt gewaehlteRes auf null, sobald die Reservierung gelöscht wurde
  rgVerbuchen.disabled = true;
  try {
    // Fahrgäste, die dieser Verkauf hinzufügen würde (Familienticket = 4 Personen, Gruppenfahrkarten je 1 Person)
    const kategorieSummen = {};
    posten.forEach((p) => { kategorieSummen[p.kategorie] = (kategorieSummen[p.kategorie] || 0) + personenFuer("s", p); });
    onlinePosten.forEach((p) => { kategorieSummen[p.kategorie] = (kategorieSummen[p.kategorie] || 0) + personenFuer("o", p); });
    gruppenPosten.forEach((g) => { kategorieSummen[g.kategorie] = (kategorieSummen[g.kategorie] || 0) + g.anzahl * (g.personen || 1); });
    const neuePersonen = Object.values(kategorieSummen).reduce((a, b) => a + b, 0);

    const fahrtSnap = fahrtRef ? await getDoc(fahrtRef) : null;
    if (fahrtSnap && fahrtSnap.exists()) {
      const d = fahrtSnap.data();
      const belegt = (d.einzelperson || 0) + (d.familien || 0) + (d.gruppen || 0);
      const sitzplaetze = d.sitzplaetze || 0;
      if (sitzplaetze > 0 && belegt + neuePersonen > sitzplaetze) {
        const weiter = await frageSitzplatzWarnung(
          `Belegt: ${belegt} von ${sitzplaetze} Sitzplätzen. Dieser Verkauf würde auf ${belegt + neuePersonen} erhöhen.`
        );
        if (!weiter) { rgVerbuchen.disabled = false; return; }
      }
    }

    const grundTeile = posten.map((p) => `${p.anzahl}× ${p.label}`);
    grundTeile.push(...gruppenPosten.map((g) => `${g.anzahl}× ${g.label} (${euro(g.einzelpreis)}/Person)`));
    grundTeile.push(...artikelPosten.map((a) => `${a.anzahl}× ${a.label}`));
    grundTeile.push(...onlinePosten.map((p) => `${p.anzahl}× ${p.label} (online bezahlt, pretix)`));
    if (gutscheinPosten.length) grundTeile.push(...gutscheinPosten.map((g) => `− ${g.anzahl}× ${g.label}`));
    const grund = "Verkauf: " + grundTeile.join(", ");

    const eintraegeRef = collection(db, "verkaeufe", `${session.fahrtag}_${session.standort}`, "eintraege");
    const verkaufEintragIds = [];
    for (const p of posten) {
      const ref = await addDoc(eintraegeRef, {
        ticket: p.key, anzahl: p.anzahl, einzelpreis: preise[p.key] || 0,
        summe: p.anzahl * (preise[p.key] || 0), kasse: session.kasse, zahlweise, zeit: serverTimestamp()
      });
      verkaufEintragIds.push(ref.id);
    }
    for (const g of gruppenPosten) {
      const ref = await addDoc(eintraegeRef, {
        ticket: g.key, anzahl: g.anzahl, einzelpreis: g.einzelpreis,
        summe: g.anzahl * g.einzelpreis, kasse: session.kasse, zahlweise, zeit: serverTimestamp()
      });
      verkaufEintragIds.push(ref.id);
    }
    for (const p of onlinePosten) {
      const ref = await addDoc(eintraegeRef, {
        ticket: p.key, anzahl: p.anzahl, einzelpreis: preise[p.key] || 0,
        summe: p.anzahl * (preise[p.key] || 0), kasse: session.kasse, zahlweise: "online", zeit: serverTimestamp()
      });
      verkaufEintragIds.push(ref.id);
    }
    for (const a of artikelPosten) {
      const ref = await addDoc(eintraegeRef, {
        ticket: a.key, anzahl: a.anzahl, einzelpreis: a.einzelpreis,
        summe: a.anzahl * a.einzelpreis, kasse: session.kasse, zahlweise, zeit: serverTimestamp()
      });
      verkaufEintragIds.push(ref.id);
    }
    const gutscheinEintragIds = [];
    if (gutscheinPosten.length) {
      const gutscheinRef = collection(db, "gutscheine", `${session.fahrtag}_${session.standort}`, "eintraege");
      for (const g of gutscheinPosten) {
        const ref = await addDoc(gutscheinRef, {
          typ: g.key, anzahl: g.anzahl, wert: g.wert, kasse: session.kasse, zeit: serverTimestamp()
        });
        gutscheinEintragIds.push(ref.id);
      }
    }

    const rueckgeld = istBar ? Math.max(0, rgGegebenCents - zuZahlen) : 0;
    let hint;
    if (zuZahlen === 0 && onlinePosten.length && !posten.length && !gruppenPosten.length && !artikelPosten.length) {
      hint = "Online-Tickets ausgegeben, kein Betrag fällig.";
    } else if (zuZahlen === 0) {
      hint = "Verkauf komplett mit Gutschein bezahlt, kein Betrag fällig.";
    } else if (istBar) {
      hint = `${euro(zuZahlen)} erhalten, ${euro(rueckgeld)} Rückgeld.`;
    } else {
      hint = `${euro(zuZahlen)} per Karte gebucht.`;
    }

    const ereignisIds = [];
    let reservierungDetails = null;
    let fahrtGezaehlt = false;
    if (fahrtSnap && fahrtSnap.exists()) {
      let zaehlFehler = null;
      try {
        const updates = {};
        Object.entries(kategorieSummen).forEach(([kat, anz]) => { updates[kat] = increment(anz); });
        await updateDoc(fahrtRef, updates);
        fahrtGezaehlt = true; // ab hier ist gezählt – Storno muss das wieder abziehen
        for (const [kat, anz] of Object.entries(kategorieSummen)) {
          const ref = await addDoc(collection(fahrtRef, "ereignisse"), {
            kategorie: kat, anzahl: anz, kasse: session.kasse, zeit: serverTimestamp(),
            standort: session.standort,
            ...(kat !== "gruppen" && gewRes && gewResModus === "online" ? { hinweis: "Online-Reservierung: " + gewRes.name } : {}),
            ...(kat === "gruppen" && gewRes ? {
              gruppenName: gewRes.name,
              erwachsene: (gruppenPosten.find((g) => g.key === "ge") || {}).anzahl || 0,
              kinder: (gruppenPosten.find((g) => g.key === "gk") || {}).anzahl || 0,
              hinweis: "Reservierung: " + gewRes.name
            } : {})
          });
          ereignisIds.push(ref.id);
        }
        // Gewählte Gruppenreservierung als "angekommen" abhaken (= Reservierung löschen)
        if (gewRes && ((gewResModus === "gruppe" && (kategorieSummen.gruppen || 0) > 0) || (gewResModus === "online" && onlinePosten.length))) {
          await deleteDoc(doc(fahrtRef, "reservierungen", gewRes.id));
          reservierungDetails = { name: gewRes.name, daten: gewRes.daten };
          scanEintragErledigt(gewRes.id, "verbucht");
        }
      } catch (e) {
        zaehlFehler = e;
        console.error("Fahrgastzählung:", e);
      }
      rgVerbuchenHint.textContent = zaehlFehler
        ? hint + " ACHTUNG: Fahrgastzählung/Reservierung nicht vollständig (" + zaehlFehler.message + ") – bitte in der Fahrgastzählapp prüfen."
        : hint + " Fahrgäste wurden automatisch gezählt.";
    } else {
      rgVerbuchenHint.textContent = istSchulung() ? hint + " Schulung ohne Verbindung: Es wurde nichts an den Fahrgastzähler übertragen (Übungsfahrt beim Kasse-Öffnen wählen, um zu verbinden)." : hint + " Achtung: Für diesen Fahrtag läuft noch keine Zählung in der Fahrgastzählapp – Fahrgastzahlen wurden nicht aktualisiert.";
    }

    // Alles, was ein späteres "Stornieren" braucht, um Verkauf, Gutscheine
    // und Fahrgastzählung sauber wieder rückgängig zu machen.
    const verkaufDetails = {
      fahrtId: (fahrtSnap && fahrtSnap.exists() && fahrtGezaehlt) ? session.fahrtId : null,
      posten: posten.map((p) => ({ ticket: p.key, label: p.label, anzahl: p.anzahl, einzelpreis: preise[p.key] || 0 }))
        .concat(gruppenPosten.map((g) => ({ ticket: g.key, label: g.label, anzahl: g.anzahl, einzelpreis: g.einzelpreis })))
        .concat(artikelPosten.map((a) => ({ ticket: a.key, label: a.label, anzahl: a.anzahl, einzelpreis: a.einzelpreis })))
        .concat(onlinePosten.map((p) => ({ ticket: p.key, label: p.label + " (online)", anzahl: p.anzahl, einzelpreis: preise[p.key] || 0 }))),
      verkaufEintragIds,
      gutscheine: gutscheinPosten.map((g) => ({ typ: g.key, label: g.label, anzahl: g.anzahl, wert: g.wert })),
      gutscheinEintragIds,
      kategorieSummen,
      ereignisIds,
      reservierung: reservierungDetails,
      artikelBar: istBar ? Math.min(artikelTotalCents(), zuZahlen) : 0
    };
    await bucheKassenbuch(istBar ? "einzahlung" : "kartenzahlung", zuZahlen, grund, verkaufDetails);
    verkaufZaehler++; // für das Lern-Tutorial

    if (istSchulung() && gewRes && ((gewResModus === "gruppe" && gruppenPosten.length) || (gewResModus === "online" && onlinePosten.length))) {
      reservierungen = reservierungen.filter((r) => r.id !== gewRes.id); // Demo-Reservierung ist "angekommen"
    }
    gewaehlteRes = null; renderResPanel();
    saleQty = {}; gruppenQty = { ge: 0, gk: 0 }; gruppenPreis = { ge: 0, gk: 0 };
    artikelQty = { auf: 0 }; onlineQty = {}; famKinder = {}; setVtab("fahrkarten");
    gutscheinQty = { familie: 0, einzelperson: 0 }; rgGegebenCents = 0;
    renderSaleList();
    updateRgDisplay();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    rgVerbuchenHint.textContent = "Fehler: " + err.message;
  } finally {
    rgVerbuchen.disabled = false;
  }
});

// ===========================================================
// KASSENBUCH
// ===========================================================
function subscribeFahrt() {
  if (!fahrtRef) {
    // Manuell eingegebener Fahrtag ohne bekannte "fahrten"-Dokument-ID:
    // Verbindungsstatus stattdessen am Kassenbuch ablesen.
    unsubFahrt = onSnapshot(kassenbuchRef, (snap) => {
      setConnStatus(snap.metadata.fromCache ? "offline" : "online");
    }, () => setConnStatus("offline"));
    return;
  }
  unsubFahrt = onSnapshot(fahrtRef, (snap) => {
    setConnStatus(snap.metadata.fromCache ? "offline" : "online");
    fahrtDaten = snap.exists() ? snap.data() : null;
    if (snap.exists()) pruefeVollbesetzt(snap.data());
    renderPlatzBar();
  }, (err) => {
    setConnStatus("offline");
  });
}

// ---------------------------------------------------------
// Stückelungsrechner (für Anfangsbestand und gezählten Endbestand)
// ---------------------------------------------------------
function stueckelungSumme(counts) {
  return KASSEN_STUECKELUNG.reduce((sum, d) => sum + (counts[String(d.cents)] || 0) * d.cents, 0);
}

function renderStueckelungsGrid(gridEl, counts, onChange) {
  gridEl.innerHTML = KASSEN_STUECKELUNG.map((d) => {
    const anzahl = counts[String(d.cents)] || 0;
    return `<div class="stueck-eingabe">
      <label>${d.label}</label>
      <input type="text" inputmode="numeric" data-cents="${d.cents}" value="${anzahl || ""}" placeholder="0">
      <span class="stueck-sub">${euro(anzahl * d.cents)}</span>
    </div>`;
  }).join("");
  gridEl.querySelectorAll("input").forEach((input) => {
    input.addEventListener("change", () => {
      const cents = input.dataset.cents;
      const anzahl = Math.max(0, parseInt(input.value, 10) || 0);
      counts[cents] = anzahl;
      renderStueckelungsGrid(gridEl, counts, onChange);
      onChange(counts);
    });
  });
}

function onAnfangsbestandStueckChange(counts) {
  const summe = stueckelungSumme(counts);
  anfangsbestandInput.value = (summe / 100).toFixed(2).replace(".", ",");
}

function onEndbestandStueckChange(counts) {
  renderKassenbuch();
}

anfangsbestandStueckelnToggle.addEventListener("click", () => {
  anfangsbestandStueckelungGrid.classList.toggle("hidden");
});
anfangsbestandInput.addEventListener("input", () => { anfangsbestandCounts = {}; });

function subscribeKassenbuch() {
  unsubKassenbuch = onSnapshot(kassenbuchRef, (snap) => {
    if (snap.exists()) {
      const d = snap.data();
      kassenbuchAnfangCents = d.anfangsbestand || 0;
      schnittBisMs = d.schnittBis && d.schnittBis.toMillis ? d.schnittBis.toMillis() : 0;
      anfangsbestandQuelle.textContent = d.anfangsbestandQuelle ? `(vorgeschlagen aus Endbestand vom ${formatDateDE(d.anfangsbestandQuelle)} – änderbar)` : "";
      if (d.anfangsbestand == null) anfangsbestandVorbelegen();
      anfangsbestandInput.value = (kassenbuchAnfangCents / 100).toFixed(2).replace(".", ",");
      anfangsbestandCounts = d.anfangsbestandStueckelung || {};
      endbestandCounts = d.endbestandStueckelung || {};
    } else {
      kassenbuchAnfangCents = 0;
      schnittBisMs = 0;
      anfangsbestandQuelle.textContent = "";
      anfangsbestandVorbelegen();
      anfangsbestandInput.value = "";
      anfangsbestandCounts = {};
      endbestandCounts = {};
    }
    renderStueckelungsGrid(anfangsbestandStueckelungGrid, anfangsbestandCounts, onAnfangsbestandStueckChange);
    renderStueckelungsGrid(endbestandStueckelungGrid, endbestandCounts, onEndbestandStueckChange);
    renderKassenbuch();
    renderKbListe();
  }, (err) => showToast("Fehler beim Laden des Kassenbuchs: " + err.message));
}

function subscribeBuchungen() {
  const q = query(collection(kassenbuchRef, "buchungen"), orderBy("zeit", "desc"));
  unsubBuchungen = onSnapshot(q, (snap) => {
    buchungenListe = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    // Bar bezahlter Artikelanteil (nach Gutschein-Abzug) aus den echten Buchungen
    artikelBarUmsatz = buchungenListe
      .filter((b) => b.typ === "einzahlung" && !b.storniert && b.verkaufDetails)
      .reduce((s, b) => s + (b.verkaufDetails.artikelBar || 0), 0);
    renderKassenbuch();
    renderKbListe();
    renderBericht();
  }, (err) => showToast("Fehler beim Laden der Buchungen: " + err.message));
}

function renderKassenbuch() {
  const aktiv = buchungenListe.filter((b) => !b.storniert);
  const einSumme = aktiv.filter(b => b.typ === "einzahlung").reduce((s, b) => s + (b.betrag || 0), 0);
  const ausSumme = aktiv.filter(b => b.typ === "auszahlung").reduce((s, b) => s + (b.betrag || 0), 0);
  const gesamt = kassenbuchAnfangCents + einSumme - ausSumme;
  kbAnfang.textContent = euro(kassenbuchAnfangCents);
  // "Einzahlungen" gesamt wird für die Anzeige aufgeteilt in Fahrkartenverkauf und
  // Aufkleber/Postkarte (beide zusammen ergeben weiterhin dieselbe Gesamtsumme).
  const einArtikel = Math.min(artikelBarUmsatz, einSumme);
  const einTicket = einSumme - einArtikel;
  kbEin.textContent = "+ " + euro(einTicket);
  kbEinArtikel.textContent = "+ " + euro(einArtikel);
  kbAus.textContent = "− " + euro(ausSumme);
  kbTotal.textContent = euro(gesamt);
  const kartenSumme = aktiv.filter(b => b.typ === "kartenzahlung").reduce((s, b) => s + (b.betrag || 0), 0);
  kbKarteSumme.textContent = euro(kartenSumme);

  const endSumme = stueckelungSumme(endbestandCounts);
  endbestandGezaehltSumme.textContent = euro(endSumme);
  endbestandSoll.textContent = euro(gesamt);
  const diff = endSumme - gesamt;
  endbestandDiff.textContent = (diff >= 0 ? "+" : "") + euro(diff);
  endbestandDiffRow.classList.toggle("diff-ok", diff === 0);
  endbestandDiffRow.classList.toggle("diff-bad", diff !== 0);
}

function renderKbListe() {
  if (!buchungenListe.length) {
    kbList.innerHTML = '<li class="activity-empty">Noch keine Buchungen heute.</li>';
    return;
  }
  kbList.innerHTML = buchungenListe.slice(0, 100).map((b) => {
    const sign = b.typ === "auszahlung" ? "−" : "+";
    const cls = b.typ === "auszahlung" ? "activity-delta-neg" : b.typ === "kartenzahlung" ? "activity-delta-karte" : "activity-delta-pos";
    const bezeichnung = b.typ === "einzahlung" ? "Einzahlung" : b.typ === "auszahlung" ? "Auszahlung" : "Kartenzahlung";
    const zeitMs = b.zeit && b.zeit.toMillis ? b.zeit.toMillis() : Infinity;
    const festgeschrieben = zeitMs <= schnittBisMs;
    const darfStorno = !tagGesperrt && !festgeschrieben && (istAdminUser || (b.uid && b.uid === currentUid));
    const aktionEl = b.storniert
      ? `<span class="activity-storniert-label">storniert${b.storniertVon ? " · " + escapeHtml(b.storniertVon) : ""}</span>`
      : darfStorno
        ? `<button type="button" class="activity-storno-btn" data-id="${b.id}">Stornieren</button>`
        : `<span class="activity-storniert-label">${festgeschrieben ? "🔒 Kassenschnitt" : tagGesperrt ? "🔒 abgeschlossen" : "nur Ersteller/Admin"}</span>`;
    return `<li class="${b.storniert ? "activity-storniert" : ""}">
      <span class="activity-desc">${escapeHtml(b.kasse || "Kasse")} · ${escapeHtml(b.grund || bezeichnung)}</span>
      <span class="${cls}">${sign} ${euro(b.betrag || 0)}${b.typ === "kartenzahlung" ? " (Karte)" : ""}</span>
      <span class="activity-time">${formatTimeDE(b.zeit)}</span>
      ${aktionEl}
    </li>`;
  }).join("");

  kbList.querySelectorAll(".activity-storno-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const buchung = buchungenListe.find((b) => b.id === btn.dataset.id);
      if (buchung) stornoBuchung(buchung, btn);
    });
  });
}

async function bucheKassenbuch(typ, betragCents, grund, verkaufDetails) {
  const snap = await getDoc(kassenbuchRef);
  if (!snap.exists()) {
    await setDoc(kassenbuchRef, {
      fahrtag: session.fahrtag, standort: session.standort,
      erstellt: serverTimestamp(), aktualisiert: serverTimestamp()
    });
  } else {
    await updateDoc(kassenbuchRef, { aktualisiert: serverTimestamp() });
  }
  const ref = await addDoc(collection(kassenbuchRef, "buchungen"), {
    typ, betrag: betragCents, grund: grund || "", kasse: session.kasse, uid: currentUid,
    storniert: false,
    ...(verkaufDetails ? { verkaufDetails } : {}),
    zeit: serverTimestamp()
  });
  return ref.id;
}

anfangsbestandSpeichern.addEventListener("click", async () => {
  const cents = toCents(anfangsbestandInput.value);
  try {
    await setDoc(kassenbuchRef, {
      fahrtag: session.fahrtag, standort: session.standort,
      anfangsbestand: cents, anfangsbestandStueckelung: anfangsbestandCounts,
      anfangsbestandQuelle: null,
      aktualisiert: serverTimestamp()
    }, { merge: true });
    protokolliere("anfangsbestand", `Anfangsbestand gesetzt: ${euro(cents)} (vorher ${euro(kassenbuchAnfangCents)})`);
    showToast("Anfangsbestand gespeichert: " + euro(cents));
  } catch (err) {
    showToast("Fehler: " + err.message);
  }
});

endbestandSpeichern.addEventListener("click", async () => {
  const summe = stueckelungSumme(endbestandCounts);
  try {
    await setDoc(kassenbuchRef, {
      fahrtag: session.fahrtag, standort: session.standort,
      endbestandStueckelung: endbestandCounts, endbestandGezaehlt: summe,
      aktualisiert: serverTimestamp()
    }, { merge: true });
    protokolliere("endbestand", `Gezählter Endbestand gespeichert: ${euro(summe)}`);
    endbestandHinweis.textContent = "Gezählter Endbestand gespeichert: " + euro(summe);
    setTimeout(() => { endbestandHinweis.textContent = ""; }, 4000);
  } catch (err) {
    endbestandHinweis.textContent = "Fehler: " + err.message;
  }
});

kbEinzahlungBtn.addEventListener("click", () => openNumpad("einzahlung", "Einzahlung – Betrag", 0, true));
kbAuszahlungBtn.addEventListener("click", () => openNumpad("auszahlung", "Auszahlung – Betrag", 0, true));

// ===========================================================
// VERKAUFSBERICHT
// ===========================================================
// ticketBestand/Gutscheine/Bemerkung werden direkt in Firestore gespeichert
// (gemeinsam pro Fahrtag, für alle Kassen sichtbar). Kartenzahlung wird
// nicht mehr manuell eingetragen, sondern live aus den im Kassenbuch
// erfassten Kartenzahlungen berechnet.
function subscribeBericht() {
  unsubBericht = onSnapshot(berichtRef, (snap) => {
    const d = snap.exists() ? snap.data() : {};
    ticketBestand = d.ticketBestand || {};
    aktiveTicketTypes().forEach((t) => { if (!ticketBestand[t.key]) ticketBestand[t.key] = {}; });

    berichtGruppen.value = d.gruppenEinnahme != null ? (d.gruppenEinnahme / 100).toFixed(2).replace(".", ",") : "";
    berichtOnline.value = d.onlineBetrag != null ? (d.onlineBetrag / 100).toFixed(2).replace(".", ",") : "";
    berichtKarte.value = d.kartenzahlung != null ? (d.kartenzahlung / 100).toFixed(2).replace(".", ",") : "";
    berichtGutscheinFamilie.value = d.gutscheinFamilieAnzahl != null ? d.gutscheinFamilieAnzahl : "";
    berichtGutscheinEinzel.value = d.gutscheinEinzelAnzahl != null ? d.gutscheinEinzelAnzahl : "";
    if (d.bemerkung) berichtBemerkung.value = d.bemerkung;

    renderBericht();
  }, (err) => showToast("Fehler beim Laden des Berichts: " + err.message));
}

function subscribeVerkaeufe() {
  const ref = collection(db, "verkaeufe", `${session.fahrtag}_${session.standort}`, "eintraege");
  unsubVerkaeufe = onSnapshot(ref, (snap) => {
    const sums = {};
    aktiveTicketTypes().forEach((t) => { sums[t.key] = { anzahl: 0, umsatz: 0 }; });
    let artikelBar = 0, onlineSumme = 0;
    snap.forEach((d) => {
      const x = d.data();
      if (x.zahlweise === "online") onlineSumme += x.summe || 0;
      if (!sums[x.ticket]) sums[x.ticket] = { anzahl: 0, umsatz: 0 };
      sums[x.ticket].anzahl += x.anzahl || 0;
      sums[x.ticket].umsatz += x.summe || 0;
      if (ARTIKEL_TYPES.some((a) => a.key === x.ticket) && x.zahlweise !== "karte") {
        artikelBar += x.summe || 0; // ältere Einträge ohne Feld = Bar
      }
    });
    verkaeufeSums = sums;
    onlineSumCents = onlineSumme;
    renderBericht();
    renderKassenbuch();
  }, (err) => showToast("Fehler beim Laden der Verkäufe: " + err.message));
}

function subscribeGutscheine() {
  const ref = collection(db, "gutscheine", `${session.fahrtag}_${session.standort}`, "eintraege");
  unsubGutscheine = onSnapshot(ref, (snap) => {
    const sums = { familie: 0, einzelperson: 0 };
    snap.forEach((d) => {
      const x = d.data();
      if (sums[x.typ] != null) sums[x.typ] += x.anzahl || 0;
    });
    gutscheineSums = sums;
    renderBericht();
  }, (err) => showToast("Fehler beim Laden der Gutscheine: " + err.message));
}

// Anzahl verkaufter Tickets einer Art = Endstand − Anfangsbestand der fortlaufenden
// Fahrkartennummern. null, wenn einer der beiden Werte fehlt oder der Endstand
// kleiner als der Anfangsbestand ist (z. B. weil noch nicht eingetragen).
function ticketVerkauft(key) {
  const b = ticketBestand[key] || {};
  if (b.anfang == null || b.ende == null) return null;
  const diff = b.ende - b.anfang;
  return diff >= 0 ? diff : null;
}

// Summe aller im Kassenbuch erfassten Kartenzahlungen (aller Kassen, heute).
function kartenzahlungSummeCents() {
  return buchungenListe.filter((b) => b.typ === "kartenzahlung" && !b.storniert).reduce((s, b) => s + (b.betrag || 0), 0);
}

// Tatsächlich bar eingenommenes Geld aus Ticket-/Gruppenverkäufen (heute, alle
// Kassen) für den Verkaufsbericht — ohne Artikel (Aufkleber/Postkarte), die laut
// Vorgabe nicht in den Verkaufsbericht einfließen sollen.
function verkaufBarSummeCents() {
  const gesamt = buchungenListe
    .filter((b) => b.typ === "einzahlung" && !b.storniert && (b.grund || "").startsWith("Verkauf:"))
    .reduce((s, b) => s + (b.betrag || 0), 0);
  return Math.max(0, gesamt - artikelBarUmsatz);
}

// Summe der heute im Verkauf-Tab verkauften Gruppenfahrkarten (ticket "ge"/"gk"),
// aus derselben "verkaeufe"-Collection wie die normalen Tickets.
function gruppenVerkaufSummeCents() {
  return (verkaeufeSums.ge ? verkaeufeSums.ge.umsatz : 0) + (verkaeufeSums.gk ? verkaeufeSums.gk.umsatz : 0);
}

// Wert der online (pretix) bezahlten Tickets: leeres Feld = automatisch aus den Verkäufen
function onlineBetragCents() {
  return berichtOnline.value.trim() === "" ? onlineSumCents : toCents(berichtOnline.value);
}

function renderBericht() {
  let gesamteinnahme = 0;
  berichtBody.innerHTML = aktiveTicketTypes().map((t) => {
    const b = ticketBestand[t.key] || {};
    const verkauft = ticketVerkauft(t.key);
    const preis = preise[t.key] || 0;
    const umsatz = verkauft != null ? verkauft * preis : 0;
    gesamteinnahme += umsatz;
    return `<tr data-key="${t.key}">
      <td>${t.label}</td>
      <td><input type="text" class="bericht-anfang" inputmode="numeric" maxlength="4" placeholder="–" value="${b.anfang != null ? b.anfang : ""}" data-key="${t.key}"></td>
      <td><input type="text" class="bericht-ende" inputmode="numeric" maxlength="4" placeholder="–" value="${b.ende != null ? b.ende : ""}" data-key="${t.key}"></td>
      <td class="kb-mono">${verkauft != null ? verkauft : "–"}</td>
      <td>${euro(preis)}</td>
      <td class="bericht-umsatz kb-mono">${euro(umsatz)}</td>
    </tr>`;
  }).join("");
  gesamteinnahme += toCents(berichtGruppen.value);
  berichtGesamt.textContent = euro(gesamteinnahme);
  berichtSummeEinnahme.textContent = euro(gesamteinnahme);
  berichtGruppenAutoWert.textContent = euro(gruppenVerkaufSummeCents());

  const kartenzahlungCents = toCents(berichtKarte.value);
  berichtKarteAutoWert.textContent = euro(kartenzahlungSummeCents());

  const gutscheinFamilieAnzahl = Math.max(0, parseInt(berichtGutscheinFamilie.value, 10) || 0);
  const gutscheinFamilieBetrag = gutscheinFamilieAnzahl * (preise.rf || 0);
  const gutscheinEinzelAnzahl = Math.max(0, parseInt(berichtGutscheinEinzel.value, 10) || 0);
  const gutscheinEinzelBetrag = gutscheinEinzelAnzahl * (preise.ra || 0);
  berichtGutscheinFamilieBetrag.textContent = euro(gutscheinFamilieBetrag);
  berichtGutscheinEinzelBetrag.textContent = euro(gutscheinEinzelBetrag);
  berichtGutscheinFamilieAutoWert.textContent = gutscheineSums.familie || 0;
  berichtGutscheinEinzelAutoWert.textContent = gutscheineSums.einzelperson || 0;

  const onlineCents = onlineBetragCents();
  berichtOnlineAutoWert.textContent = euro(onlineSumCents);
  const abzug = kartenzahlungCents + gutscheinFamilieBetrag + gutscheinEinzelBetrag + onlineCents;
  berichtSummeAbzug.textContent = euro(abzug);
  const bargeld = gesamteinnahme - abzug;
  berichtBargeld.textContent = euro(bargeld);

  berichtAppUmsatz.textContent = euro(verkaufBarSummeCents());
  updateBerichtDiff(bargeld, verkaufBarSummeCents());

  const attachNumberInput = (selector, feld) => {
    berichtBody.querySelectorAll(selector).forEach((input) => {
      input.addEventListener("change", () => {
        const key = input.dataset.key;
        const val = input.value.trim() === "" ? null : Math.max(0, parseInt(input.value, 10) || 0);
        if (!ticketBestand[key]) ticketBestand[key] = {};
        ticketBestand[key][feld] = val;
        renderBericht();
      });
    });
  };
  attachNumberInput(".bericht-anfang", "anfang");
  attachNumberInput(".bericht-ende", "ende");
}

// diff = Ist (bar verkauft laut Kassenapp) − Soll (erwartete Bargeldeinnahmen).
// Negativ = es fehlt Geld, positiv = mehr Bargeld vorhanden als laut Berechnung nötig.
function updateBerichtDiff(bargeldCents, appUmsatzCents) {
  const diff = appUmsatzCents - bargeldCents;
  berichtDiff.textContent = (diff >= 0 ? "+" : "") + euro(diff);
  berichtDiffRow.classList.toggle("diff-ok", diff === 0);
  berichtDiffRow.classList.toggle("diff-bad", diff !== 0);
}

[berichtGruppen, berichtKarte, berichtOnline, berichtGutscheinFamilie, berichtGutscheinEinzel].forEach((input) => {
  input.addEventListener("input", renderBericht);
});
berichtKarteAuto.addEventListener("click", () => {
  berichtKarte.value = (kartenzahlungSummeCents() / 100).toFixed(2).replace(".", ",");
  renderBericht();
});
berichtOnlineAuto.addEventListener("click", () => {
  berichtOnline.value = (onlineSumCents / 100).toFixed(2).replace(".", ",");
  renderBericht();
});
berichtGruppenAuto.addEventListener("click", () => {
  berichtGruppen.value = (gruppenVerkaufSummeCents() / 100).toFixed(2).replace(".", ",");
  renderBericht();
});
berichtGutscheinFamilieAuto.addEventListener("click", () => {
  berichtGutscheinFamilie.value = gutscheineSums.familie || 0;
  renderBericht();
});
berichtGutscheinEinzelAuto.addEventListener("click", () => {
  berichtGutscheinEinzel.value = gutscheineSums.einzelperson || 0;
  renderBericht();
});

berichtSpeichern.addEventListener("click", async () => {
  try {
    await setDoc(berichtRef, {
      fahrtag: session.fahrtag, standort: session.standort,
      ticketBestand,
      kartenzahlung: toCents(berichtKarte.value),
      onlineBetrag: berichtOnline.value.trim() === "" ? null : toCents(berichtOnline.value),
      gruppenEinnahme: toCents(berichtGruppen.value),
      gutscheinFamilieAnzahl: Math.max(0, parseInt(berichtGutscheinFamilie.value, 10) || 0),
      gutscheinEinzelAnzahl: Math.max(0, parseInt(berichtGutscheinEinzel.value, 10) || 0),
      bemerkung: berichtBemerkung.value.trim(),
      kasse: session.kasse, aktualisiert: serverTimestamp()
    }, { merge: true });
    berichtHinweis.textContent = "Bericht gespeichert.";
    setTimeout(() => { berichtHinweis.textContent = ""; }, 4000);
  } catch (err) {
    berichtHinweis.textContent = "Fehler: " + err.message;
  }
});

// Baut denselben Bericht, den auch die Anzeige/der Text-Export nutzt, als
// reines Datenobjekt für die Übertragung an Google Sheets.
function buildBerichtPayload() {
  const zeilen = aktiveTicketTypes().map((t) => {
    const b = ticketBestand[t.key] || {};
    const verkauft = ticketVerkauft(t.key);
    const preis = preise[t.key] || 0;
    const umsatz = verkauft != null ? verkauft * preis : 0;
    return { label: t.label, anfang: b.anfang ?? null, ende: b.ende ?? null, verkauft, preis, umsatz };
  });
  const gruppenEinnahme = toCents(berichtGruppen.value);
  const gesamteinnahme = zeilen.reduce((s, z) => s + (z.umsatz || 0), 0) + gruppenEinnahme;

  const gutscheinFamilieAnzahl = Math.max(0, parseInt(berichtGutscheinFamilie.value, 10) || 0);
  const gutscheinFamilieBetrag = gutscheinFamilieAnzahl * (preise.rf || 0);
  const gutscheinEinzelAnzahl = Math.max(0, parseInt(berichtGutscheinEinzel.value, 10) || 0);
  const gutscheinEinzelBetrag = gutscheinEinzelAnzahl * (preise.ra || 0);

  const kartenzahlung = toCents(berichtKarte.value);
  const onlineBetrag = onlineBetragCents();
  const summeAbzug = kartenzahlung + gutscheinFamilieBetrag + gutscheinEinzelBetrag + onlineBetrag;
  const bargeldEinnahmen = gesamteinnahme - summeAbzug;
  const appUmsatz = verkaufBarSummeCents();
  const differenz = appUmsatz - bargeldEinnahmen;

  return {
    fahrtag: session.fahrtag, standort: session.standort, kasse: session.kasse,
    zeilen, gruppenEinnahme, gesamteinnahme,
    kartenzahlung, onlineBetrag,
    gutscheinFamilie: { anzahl: gutscheinFamilieAnzahl, betrag: gutscheinFamilieBetrag },
    gutscheinEinzel: { anzahl: gutscheinEinzelAnzahl, betrag: gutscheinEinzelBetrag },
    summeAbzug, bargeldEinnahmen, appUmsatz, differenz,
    bemerkung: berichtBemerkung.value.trim()
  };
}

berichtSheetsBtn.addEventListener("click", async () => {
  if (istSchulung()) { berichtHinweis.textContent = "Schulung: Es wird nichts an Google Sheets gesendet."; return; }
  if (!GOOGLE_SHEETS_WEBHOOK_URL || GOOGLE_SHEETS_WEBHOOK_URL.indexOf("DEINE_") === 0) {
    berichtHinweis.textContent = "Bitte zuerst GOOGLE_SHEETS_WEBHOOK_URL in app.js eintragen (siehe google-apps-script.gs).";
    return;
  }
  berichtSheetsBtn.disabled = true;
  const alterText = berichtSheetsBtn.textContent;
  berichtSheetsBtn.textContent = "Sende…";
  try {
    const payload = buildBerichtPayload();
    const res = await fetch(GOOGLE_SHEETS_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // vermeidet CORS-Preflight bei Apps Script
      body: JSON.stringify(payload)
    });
    let ok = res.ok;
    try { const data = await res.json(); ok = ok && data.ok !== false; } catch (e) { /* Antwort evtl. nicht lesbar, aber ggf. trotzdem angekommen */ }
    berichtHinweis.textContent = ok
      ? "An Google Sheets gesendet."
      : "Google Sheets meldete einen Fehler – bitte im Sheet nachsehen.";
    setTimeout(() => { berichtHinweis.textContent = ""; }, 4000);
  } catch (err) {
    berichtHinweis.textContent = "Senden an Google Sheets fehlgeschlagen: " + err.message;
  } finally {
    berichtSheetsBtn.disabled = false;
    berichtSheetsBtn.textContent = alterText;
  }
});

berichtCsv.addEventListener("click", async () => {
  const zeilen = [`Verkaufsbericht ${formatDateDE(session.fahrtag)} – ${STANDORT_LABEL[session.standort] || session.standort}`];
  aktiveTicketTypes().forEach((t) => {
    const b = ticketBestand[t.key] || {};
    const verkauft = ticketVerkauft(t.key);
    zeilen.push(`${t.label}: ${b.anfang != null ? b.anfang : "–"} → ${b.ende != null ? b.ende : "–"} = ${verkauft != null ? verkauft : "–"} Stück`);
  });
  zeilen.push(`Gruppen in ${STANDORT_LABEL[session.standort] || session.standort}: ${berichtGruppen.value || "0,00"} €`);
  zeilen.push(`Gesamteinnahme: ${berichtGesamt.textContent}`);
  zeilen.push(`Kartenzahlung: ${euro(toCents(berichtKarte.value))}`);
  zeilen.push(`Online-Tickets (pretix, bereits bezahlt): ${euro(onlineBetragCents())}`);
  zeilen.push(`Familien-Gutscheine: ${berichtGutscheinFamilie.value || "0"} Stück (${berichtGutscheinFamilieBetrag.textContent})`);
  zeilen.push(`Einzelperson-Gutscheine: ${berichtGutscheinEinzel.value || "0"} Stück (${berichtGutscheinEinzelBetrag.textContent})`);
  zeilen.push(`Bargeldeinnahmen (erwartet): ${berichtBargeld.textContent}`);
  zeilen.push(`Bar verkauft laut Kassenapp: ${berichtAppUmsatz.textContent}`);
  zeilen.push(`Differenz (negativ = Geld fehlt): ${berichtDiff.textContent}`);
  if (berichtBemerkung.value.trim()) zeilen.push(`Bemerkung: ${berichtBemerkung.value.trim()}`);
  const text = zeilen.join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showToast("Bericht in die Zwischenablage kopiert.");
  } catch (err) {
    showToast("Kopieren nicht möglich – bitte manuell markieren.");
  }
});

// ---------------------------------------------------------
// Numpad (Gegeben / Ein-Auszahlung)
// ---------------------------------------------------------
function openNumpad(mode, title, initialCents, mitGrund) {
  numpadMode = mode;
  numpadTitle.textContent = title;
  numpadValue = initialCents > 0 ? String(initialCents) : "";
  numpadDisplay.textContent = euro(parseInt(numpadValue || "0", 10));
  numpadGrund.value = "";
  numpadGrund.classList.toggle("hidden", !mitGrund);
  numpadOverlay.classList.remove("hidden");
}
function closeNumpad() { numpadOverlay.classList.add("hidden"); numpadMode = null; }

numpadOverlay.querySelectorAll(".numpad-key").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.key;
    if (key === "back") numpadValue = numpadValue.slice(0, -1);
    else if (key === "00") { if (numpadValue.length < 6) numpadValue += "00"; }
    else if (numpadValue.length < 7) numpadValue += key;
    numpadDisplay.textContent = euro(parseInt(numpadValue || "0", 10));
  });
});
numpadCancel.addEventListener("click", closeNumpad);
numpadOk.addEventListener("click", async () => {
  const cents = parseInt(numpadValue || "0", 10);
  const mode = numpadMode;
  const grund = numpadGrund.value.trim();
  closeNumpad();

  if (mode === "gegeben") { rgGegebenCents = cents; updateRgDisplay(); return; }

  if (mode === "einzahlung" || mode === "auszahlung") {
    if (cents <= 0) { showToast("Bitte einen Betrag größer 0 eingeben."); return; }
    try {
      await bucheKassenbuch(mode, cents, grund);
      showToast(`${mode === "einzahlung" ? "Einzahlung" : "Auszahlung"} über ${euro(cents)} gebucht.`);
    } catch (err) {
      showToast("Fehler: " + err.message);
    }
  }
});

// ---------------------------------------------------------
// Toast
// ---------------------------------------------------------
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3200);
}

// Admin kann testweise die Ansicht normaler Nutzer ansehen (nur Oberfläche, Rechte bleiben unverändert)
const ansichtBtn = el("ansichtBtn");
function aktualisiereAnsichtBtn() {
  ansichtBtn.classList.toggle("hidden", !istAdminEcht);
  ansichtBtn.textContent = istAdminUser ? "👁 Nutzeransicht" : "↩ Admin-Ansicht";
}
ansichtBtn.addEventListener("click", () => {
  istAdminUser = !istAdminUser;
  aktualisiereAnsichtBtn();
  korrekturBereich.classList.toggle("hidden", !istAdminUser);
  [renderDienstplan, renderKassenbuch, renderBericht].forEach((f) => { try { f(); } catch (e) { console.warn(e); } });
  showToast(istAdminUser ? "Admin-Ansicht" : "Nutzeransicht: so sehen es normale Nutzer.");
});

changeSessionBtn.addEventListener("click", leaveApp);
logoutBtn.addEventListener("click", () => {
  stoppeDienstplan();
  stoppeSicherheitsFunktionen();
  [unsubKassenbuch, unsubBuchungen, unsubFahrt, unsubBericht, unsubPreise, unsubVerkaeufe, unsubGutscheine].forEach((u) => u && u());
  logout();
});

window.addEventListener("online", () => setConnStatus(fahrtRef ? "online" : "connecting"));
window.addEventListener("offline", () => setConnStatus("offline"));

// ---------------------------------------------------------
// Ansicht: Kompakt (Handy) / Ausführlich (PC, Tablet)
// ---------------------------------------------------------
const VIEW_LS_KEY = "kb_kasse_kompakt";
function applyViewMode(compact) {
  document.body.classList.toggle("compact", compact);
  viewToggle.setAttribute("aria-pressed", compact ? "true" : "false");
}
function initViewToggle() {
  let compact = localStorage.getItem(VIEW_LS_KEY) === "1";
  applyViewMode(compact);
  viewToggle.addEventListener("click", () => {
    compact = !compact;
    localStorage.setItem(VIEW_LS_KEY, compact ? "1" : "0");
    applyViewMode(compact);
  });
}

// ---------------------------------------------------------
// Start
// ---------------------------------------------------------
initSetupScreen();
initViewToggle();


// ===========================================================
// SICHERHEIT & REVISION: Protokoll, Kassenschnitt, Tagesabschluss
// ===========================================================
const kassenschnittBtn = el("kassenschnittBtn");
const kassenschnittListe = el("kassenschnittListe");
const logListe = el("logListe");
const korrekturBereich = el("korrekturBereich");
const korrekturText = el("korrekturText");
const korrekturSpeichern = el("korrekturSpeichern");
let unsubLog = null, unsubSchnitte = null, nachtTimer = null, tagesabschlussLaeuft = false;
let anfangsVorbelegtFuer = null;

function berlinHeute() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function jsonSicher(obj) {
  return JSON.stringify(obj, (k, v) => (v && typeof v === "object" && typeof v.toDate === "function") ? v.toDate().toISOString() : v);
}

// Unveränderliches Änderungsprotokoll (append-only, siehe firestore.rules)
function protokolliere(aktion, text, extra) {
  if (!session) return;
  addDoc(collection(db, "aenderungslog"), {
    aktion, text, uid: currentUid, kasse: session.kasse,
    fahrtag: session.fahrtag, standort: session.standort,
    zeit: serverTimestamp(), ...(extra || {})
  }).catch((err) => console.warn("Protokoll fehlgeschlagen:", err));
}

function starteSicherheitsFunktionen() {
  korrekturBereich.classList.toggle("hidden", !istAdminUser);

  unsubLog = onSnapshot(query(collection(db, "aenderungslog"),
    where("fahrtag", "==", session.fahrtag), where("standort", "==", session.standort)), (snap) => {
    const liste = snap.docs.map((d) => d.data()).sort((a, b) => (b.zeit?.toMillis?.() || Infinity) - (a.zeit?.toMillis?.() || Infinity));
    logListe.innerHTML = liste.length ? liste.map((l) => `<li>
      <span class="activity-desc">${escapeHtml(l.kasse || "")} · ${l.aktion === "korrektur" ? "<strong>NACHTRAG</strong> · " : ""}${escapeHtml(l.text || l.aktion)}</span>
      <span class="activity-time">${formatTimeDE(l.zeit)}</span></li>`).join("")
      : '<li class="activity-empty">Noch keine Einträge.</li>';
  }, () => {});

  unsubSchnitte = onSnapshot(query(collection(db, "kassenschnitte", `${session.fahrtag}_${session.standort}`, "schnitte"), orderBy("zeit", "desc")), (snap) => {
    kassenschnittListe.innerHTML = snap.docs.map((d) => {
      const x = d.data();
      return `<li><span class="activity-desc">Schnitt ${x.nr} · ${escapeHtml(x.kasse || "")} · Soll ${euro(x.soll || 0)}${x.gezaehlt != null ? " · gezählt " + euro(x.gezaehlt) : ""}</span>
        <span class="activity-time">${formatTimeDE(x.zeit)}</span></li>`;
    }).join("");
  }, () => {});

  subscribeReservierungen();
  starteScan();
  pruefeTagesende();
  nachtTimer = setInterval(pruefeTagesende, 30000);
}

function stoppeSicherheitsFunktionen() {
  stoppeScan();
  [unsubLog, unsubSchnitte, unsubRes, unsubEreig].forEach((u) => u && u());
  unsubLog = unsubSchnitte = unsubRes = unsubEreig = null; lambrechtGezaehlt = 0;
  reservierungen = []; gewaehlteRes = null; fahrtDaten = null;
  clearInterval(nachtTimer); nachtTimer = null;
  tagGesperrt = false;
  document.body.classList.remove("tag-gesperrt");
  const b = document.getElementById("gesperrtBanner"); if (b) b.remove();
  stoppeAlarm();
  vollAktiv = false;
}

korrekturSpeichern.addEventListener("click", () => {
  const t = korrekturText.value.trim();
  if (!t) { showToast("Bitte eine Begründung eingeben."); return; }
  protokolliere("korrektur", t);
  korrekturText.value = "";
  showToast("Nachtrag protokolliert.");
});

// ---- Nachtsprung: gesperrter Tag + unveränderlicher Tagesabschluss ----
function pruefeTagesende() {
  if (!session) return;
  const vorbei = berlinHeute() > session.fahrtag;
  if (vorbei && !tagGesperrt) {
    tagGesperrt = true;
    document.body.classList.add("tag-gesperrt");
    if (!document.getElementById("gesperrtBanner")) {
      const b = document.createElement("div");
      b.id = "gesperrtBanner";
      b.className = "gesperrt-banner";
      b.textContent = "🔒 Dieser Fahrtag ist abgeschlossen (Nachtsprung). Buchungen und Kassenbuch sind nur noch lesbar. Nachträge können nur Admins als Protokolleintrag erfassen.";
      document.querySelector("main")?.prepend(b);
    }
    updateRgDisplay();
    renderKbListe();
  }
  if (vorbei) erstelleTagesabschluss();
}

async function erstelleTagesabschluss() {
  if (tagesabschlussLaeuft || istSchulung()) return;
  tagesabschlussLaeuft = true;
  try {
    const id = `${session.fahrtag}_${session.standort}`;
    const abRef = doc(db, "tagesabschluesse", id);
    if ((await getDoc(abRef)).exists()) return;
    const [kb, bu, be, ve, gu] = await Promise.all([
      getDoc(kassenbuchRef),
      getDocs(collection(kassenbuchRef, "buchungen")),
      getDoc(berichtRef),
      getDocs(collection(db, "verkaeufe", id, "eintraege")),
      getDocs(collection(db, "gutscheine", id, "eintraege"))
    ]);
    const daten = jsonSicher({
      version: 1, fahrtag: session.fahrtag, standort: session.standort,
      kassenbuch: kb.exists() ? kb.data() : null,
      buchungen: bu.docs.map((d) => ({ id: d.id, ...d.data() })),
      bericht: be.exists() ? be.data() : null,
      verkaeufe: ve.docs.map((d) => ({ id: d.id, ...d.data() })),
      gutscheine: gu.docs.map((d) => ({ id: d.id, ...d.data() }))
    });
    const pruefsumme = await sha256Hex(daten);
    await setDoc(abRef, {
      fahrtag: session.fahrtag, standort: session.standort, uid: currentUid, kasse: session.kasse,
      erstelltAm: serverTimestamp(), daten, pruefsumme, version: 1
    });
    protokolliere("tagesabschluss", `Tagesabschluss erstellt (SHA-256 ${pruefsumme.slice(0, 12)}…)`);
  } catch (err) {
    console.warn("Tagesabschluss:", err.message); // wird beim nächsten Intervall erneut versucht
  } finally {
    tagesabschlussLaeuft = false;
  }
}

// ---- Kassenschnitt ----
kassenschnittBtn.addEventListener("click", async () => {
  if (tagGesperrt) { showToast("Fahrtag ist abgeschlossen."); return; }
  if (!confirm("Kassenschnitt jetzt durchführen? Alle bisherigen Buchungen werden festgeschrieben und können nicht mehr storniert werden.")) return;
  kassenschnittBtn.disabled = true;
  try {
    const aktiv = buchungenListe.filter((b) => !b.storniert);
    const ein = aktiv.filter((b) => b.typ === "einzahlung").reduce((a, b) => a + (b.betrag || 0), 0);
    const aus = aktiv.filter((b) => b.typ === "auszahlung").reduce((a, b) => a + (b.betrag || 0), 0);
    const karte = aktiv.filter((b) => b.typ === "kartenzahlung").reduce((a, b) => a + (b.betrag || 0), 0);
    const soll = kassenbuchAnfangCents + ein - aus;
    const gez = Object.keys(endbestandCounts).length ? stueckelungSumme(endbestandCounts) : null;
    const kbSnap = await getDoc(kassenbuchRef);
    const nr = ((kbSnap.exists() && kbSnap.data().schnittNr) || 0) + 1;
    const buchungenJson = jsonSicher(buchungenListe.map((b) => ({ id: b.id, typ: b.typ, betrag: b.betrag, grund: b.grund || "", kasse: b.kasse, uid: b.uid || null, storniert: !!b.storniert, zeit: b.zeit })));
    const pruefsumme = await sha256Hex(buchungenJson + "|" + soll + "|" + kassenbuchAnfangCents);
    const sRef = await addDoc(collection(db, "kassenschnitte", `${session.fahrtag}_${session.standort}`, "schnitte"), {
      nr, zeit: serverTimestamp(), uid: currentUid, kasse: session.kasse,
      anfang: kassenbuchAnfangCents, einzahlungen: ein, auszahlungen: aus, kartenzahlungen: karte,
      soll, gezaehlt: gez, buchungenAnzahl: buchungenListe.length, buchungen: buchungenJson, pruefsumme
    });
    const zeit = (await getDoc(sRef)).data().zeit;
    await setDoc(kassenbuchRef, { schnittBis: zeit, schnittNr: nr, aktualisiert: serverTimestamp() }, { merge: true });
    protokolliere("kassenschnitt", `Kassenschnitt Nr. ${nr}: Soll ${euro(soll)}${gez != null ? ", gezählt " + euro(gez) : ""}, ${buchungenListe.length} Buchungen festgeschrieben`);
    showToast(`Kassenschnitt ${nr} gespeichert.`);
  } catch (err) {
    showToast("Fehler beim Kassenschnitt: " + err.message);
  } finally {
    kassenschnittBtn.disabled = false;
  }
});

// ---- Anfangsbestand aus dem Endbestand des letzten Fahrtags vorbelegen ----
async function anfangsbestandVorbelegen() {
  const key = session.fahrtag + "_" + session.standort;
  if (anfangsVorbelegtFuer === key) return;
  anfangsVorbelegtFuer = key;
  try {
    const snap = await getDocs(query(collection(db, "kassenbuch"), where("fahrtag", "<", session.fahrtag), orderBy("fahrtag", "desc"), limit(20)));
    const vorher = snap.docs.map((d) => d.data()).find((d) => d.standort === session.standort && d.endbestandGezaehlt != null);
    if (!vorher) return;
    await setDoc(kassenbuchRef, {
      fahrtag: session.fahrtag, standort: session.standort,
      anfangsbestand: vorher.endbestandGezaehlt,
      anfangsbestandStueckelung: vorher.endbestandStueckelung || {},
      anfangsbestandQuelle: vorher.fahrtag,
      aktualisiert: serverTimestamp()
    }, { merge: true });
    protokolliere("anfangsbestand", `Anfangsbestand automatisch aus Endbestand vom ${vorher.fahrtag} übernommen: ${euro(vorher.endbestandGezaehlt)}`);
  } catch (err) {
    anfangsVorbelegtFuer = null;
    console.warn("Vorbelegung Anfangsbestand:", err.message);
  }
}

// ===========================================================
// VOLLBESETZT-ALARM
// ===========================================================
const vollOverlay = el("vollOverlay");
const vollText = el("vollText");
const vollOk = el("vollOk");
let vollAktiv = false, alarmAudio = null, audioCtx = null, beepTimer = null, reservePct = null;

function entsperreAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume();
  } catch (e) {}
  try {
    if (!alarmAudio) {
      alarmAudio = new Audio("alarm.mp3");
      alarmAudio.loop = true;
      alarmAudio.muted = true;
      alarmAudio.play().then(() => { alarmAudio.pause(); alarmAudio.currentTime = 0; alarmAudio.muted = false; })
        .catch(() => { alarmAudio.muted = false; });
    }
  } catch (e) {}
}
document.addEventListener("pointerdown", entsperreAudio, { once: true });

function fallbackPiepen() {
  if (beepTimer || !audioCtx) return;
  const piep = () => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = "square"; o.frequency.value = 1000;
    g.gain.value = 0.25;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.25);
  };
  piep();
  beepTimer = setInterval(piep, 600);
}

let alarmWaechter = null;
function starteAlarm() {
  if (!alarmAudio) {
    alarmAudio = new Audio("alarm.mp3");
    alarmAudio.onerror = fallbackPiepen;
  }
  alarmAudio.muted = false;
  alarmAudio.loop = true;
  // Falls der Browser "loop" nicht einhält: nach dem Ende sofort neu starten
  alarmAudio.onended = () => { if (!vollOverlay.classList.contains("hidden")) { alarmAudio.currentTime = 0; alarmAudio.play().catch(() => {}); } };
  alarmAudio.currentTime = 0;
  alarmAudio.play().catch(() => fallbackPiepen());
  // Wächter: solange das Fenster offen ist, läuft der Ton – egal was passiert
  clearInterval(alarmWaechter);
  alarmWaechter = setInterval(() => {
    if (vollOverlay.classList.contains("hidden")) { clearInterval(alarmWaechter); return; }
    if (alarmAudio.paused || alarmAudio.ended) alarmAudio.play().catch(() => fallbackPiepen());
  }, 1000);
  if (navigator.vibrate) navigator.vibrate([500, 200, 500]);
}
function stoppeAlarm() {
  clearInterval(alarmWaechter); alarmWaechter = null;
  vollOverlay.classList.add("hidden"); // zuerst, damit onended nicht neu startet
  if (alarmAudio) { alarmAudio.pause(); alarmAudio.currentTime = 0; }
  clearInterval(beepTimer); beepTimer = null;
}
vollOk.addEventListener("click", stoppeAlarm);

let neustadtReserve = 0, lambrechtGezaehlt = 0;

async function ladeEinstellungen() {
  if (reservePct !== null) return;
  reservePct = 0;
  try {
    const g = await getDoc(doc(db, "einstellungen", "global"));
    if (g.exists()) {
      if (Number.isInteger(g.data().sitzplatzReservePct)) reservePct = g.data().sitzplatzReservePct;
      if (Number.isInteger(g.data().neustadtReserveFuerLambrecht)) neustadtReserve = g.data().neustadtReserveFuerLambrecht;
    }
  } catch (e) {}
}

// Freie Plätze wie in der Fahrgastzählapp: Puffer-Prozent gilt nur für Wagen mit
// pufferAnwenden; in Neustadt bleiben zusätzlich die für Lambrecht freigehaltenen
// Plätze abgezogen (soweit Lambrecht sie noch nicht selbst belegt hat).
function berechneFrei(d) {
  const sitz = d.sitzplaetze || 0;
  // Das Feld sitzplaetze der Fahrt enthält den Sitzplatz-Puffer bereits (wie in der Fahrgastzählapp).
  const angeboten = sitz;
  const belegt = (d.einzelperson || 0) + (d.familien || 0) + (d.gruppen || 0);
  const res = reserviertSumme();
  const fuerLambrecht = session.standort === "neustadt" ? Math.max(0, neustadtReserve - lambrechtGezaehlt) : 0;
  const frei = angeboten - belegt - res - fuerLambrecht;
  return { sitz, angeboten, belegt, res, fuerLambrecht, frei };
}

async function pruefeVollbesetzt(d) {
  await ladeEinstellungen();
  renderPlatzBar();
  const b = berechneFrei(d);
  const voll = b.angeboten > 0 && b.frei <= 0;
  if (voll && !vollAktiv) {
    vollAktiv = true;
    vollText.textContent = `Der Zug ist vollbesetzt: ${b.belegt + b.res} von ${b.angeboten - b.fuerLambrecht} verkaufbaren Plätzen belegt${b.res ? " (davon " + b.res + " reserviert)" : ""}. Bitte keine weiteren Fahrkarten verkaufen.`;
    vollOverlay.classList.remove("hidden");
    starteAlarm();
  } else if (!voll && vollAktiv) {
    vollAktiv = false; // Fenster und Gong bleiben, bis jemand auf OK tippt
  }
}

// ===========================================================
// MOBILE: feste Leiste "Zu zahlen" mit Sprung zum Kassenbon
// ===========================================================
const mobilePayBar = el("mobilePayBar");
const mobilePayBetrag = el("mobilePayBetrag");
function aktualisiereMobilePayBar() {
  const brutto = saleTotalCents() + gruppenTotalCents() + artikelTotalCents();
  mobilePayBar.classList.toggle("hidden", !(brutto > 0));
  mobilePayBetrag.textContent = euro(zuZahlenCents());
}
el("mobilePayBtn").addEventListener("click", () => {
  document.querySelector(".rg-panel").scrollIntoView({ behavior: "smooth", block: "start" });
});


// ===========================================================
// FREIE PLÄTZE + ANGEMELDETE GRUPPEN (aus der Fahrgastzählapp)
// ===========================================================
const platzBar = el("platzBar");
const resPanel = el("resPanel");
const resListe = el("resListe");
let fahrtDaten = null, reservierungen = [], unsubRes = null, unsubEreig = null, gewaehlteRes = null;

function reserviertSumme() {
  return reservierungen.reduce((s, r) => s + (r.anzahl || 0), 0);
}

function renderPlatzBar() {
  if (!fahrtDaten || !fahrtDaten.sitzplaetze) { platzBar.classList.add("hidden"); return; }
  const b = berechneFrei(fahrtDaten);
  const frei = b.frei;
  platzBar.classList.remove("hidden");
  platzBar.classList.toggle("platz-voll", frei <= 0);
  platzBar.classList.toggle("platz-knapp", frei > 0 && frei <= b.angeboten * 0.1);
  platzBar.innerHTML = `<span class="platz-frei">${frei > 0 ? frei : 0}</span>
    <span class="platz-text">${frei > 0 ? "Plätze frei" : "Vollbesetzt – nur noch Stehplätze"}
    <small>${b.angeboten} angeboten (${b.sitz} Sitzplätze) · ${b.belegt} gezählt${b.res ? " · " + b.res + " reserviert" : ""}${b.fuerLambrecht ? " · " + b.fuerLambrecht + " für Lambrecht frei gehalten" : ""}</small></span>`;
}

function subscribeReservierungen() {
  if (!fahrtRef) {
    if (istSchulung()) {
      // Schulung: Demo-Reservierungen, nur lokal – es wird nichts gelesen oder geschrieben
      reservierungen = [
        { id: "demo-g1", name: "Schulklasse 4b (Demo)", anzahl: 25, erwachsene: 3, kinder: 22, art: "gruppe", daten: { name: "Schulklasse 4b (Demo)", anzahl: 25 } },
        { id: "demo-g2", name: "Kegelclub Edelweiß (Demo)", anzahl: 12, erwachsene: 12, kinder: 0, art: "gruppe", daten: { name: "Kegelclub Edelweiß (Demo)", anzahl: 12 } },
        { id: "demo-o1", name: "pretix #A1B2C (Demo)", anzahl: 4, erwachsene: 2, kinder: 2, art: "online", tickets: { ra: 2, rk: 2 }, daten: { name: "pretix #A1B2C (Demo)", anzahl: 4 } },
        { id: "demo-o2", name: "pretix #D3E4F (Demo)", anzahl: 3, erwachsene: 2, kinder: 1, art: "online", tickets: { ra: 2, ek: 1 }, daten: { name: "pretix #D3E4F (Demo)", anzahl: 3 } }
      ];
      gewaehlteRes = null;
      renderResPanel();
    } else {
      resPanel.classList.add("hidden"); resPanelOnline.classList.add("hidden");
    }
    return;
  }
  unsubEreig = onSnapshot(collection(fahrtRef, "ereignisse"), (snap) => {
    lambrechtGezaehlt = snap.docs.reduce((sum, d) => {
      const x = d.data();
      return sum + (x.standort === "lambrecht" ? (x.anzahl || 0) : 0);
    }, 0);
    renderPlatzBar();
    if (fahrtDaten) pruefeVollbesetzt(fahrtDaten);
  }, () => {});
  unsubRes = onSnapshot(collection(fahrtRef, "reservierungen"), (snap) => {
    reservierungen = snap.docs.map((d) => {
      const x = d.data();
      return { id: d.id, name: x.name || "Gruppe", anzahl: x.anzahl || 0, art: x.art === "online" ? "online" : "gruppe", tickets: leseTickets(x.tickets),
        erwachsene: Number.isInteger(x.erwachsene) ? x.erwachsene : null,
        kinder: Number.isInteger(x.kinder) ? x.kinder : null, daten: x };
    });
    if (gewaehlteRes && !reservierungen.some((r) => r.id === gewaehlteRes.id)) gewaehlteRes = null;
    renderResPanel();
    renderPlatzBar();
    if (fahrtDaten) pruefeVollbesetzt(fahrtDaten);
  }, () => {});
}


// ===========================================================
// SCHULUNG: Online-Tickets vom Shop-Scanner (Handy) -> Kasse (Tablet)
// Wer mit dem Handy scannt, legt das Ticket unter seiner Benutzerkennung ab
// (schulung_scan/{uid}/eintraege). Die Kasse derselben Person zeigt es hier an;
// "Übernehmen" wählt die zugehörige Online-Bestellung aus – gebucht wird wie gewohnt.
// ===========================================================
const scanPanel = el("scanPanel");
const scanListe = el("scanListe");
let unsubScan = null, scanEintraege = [], scanBekannt = null;

function stoppeScan() {
  if (unsubScan) { unsubScan(); unsubScan = null; }
  scanEintraege = []; scanBekannt = null;
  scanPanel.classList.add("hidden");
}
function starteScan() {
  stoppeScan();
  const uid = auth.currentUser && auth.currentUser.uid;
  if (!istSchulung() || !uid) return;
  unsubScan = onSnapshot(collection(db, SCHULUNG_SCAN, uid, "eintraege"), (snap) => {
    scanEintraege = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.status === "neu")
      .sort((x, y) => String(x.datum).localeCompare(String(y.datum)));
    const erster = !scanBekannt;
    const neu = scanEintraege.filter((x) => erster || !scanBekannt.has(x.id));
    scanBekannt = new Set(snap.docs.map((d) => d.id));
    renderScan();
    // Direkt in diese Kasse übernehmen: Online-Bestellung wird ausgewählt, zum Abschluss nur noch "Kauf abschließen"
    setTimeout(() => neu.forEach((x) => scanUebernehmen(x.id, true)), erster ? 1500 : 0); // beim Öffnen erst warten, bis die Reservierungen geladen sind
  }, () => { scanPanel.classList.add("hidden"); });
}
function renderScan() {
  scanPanel.classList.toggle("hidden", !istSchulung() || !scanEintraege.length);
  scanListe.innerHTML = scanEintraege.map((x) => `<li class="sale-row">
      <div><span class="sale-name">📱 ${escapeHtml(x.name)}</span>
      <span class="sale-price">${x.personen} Personen · ${escapeHtml(ticketsText(leseTickets(x.tickets)))}</span></div>
      <button type="button" class="btn btn-brass btn-small" data-scan="${escapeHtml(x.id)}">Übernehmen</button>
      <button type="button" class="btn btn-ghost btn-small" data-scanweg="${escapeHtml(x.id)}">Verwerfen</button>
    </li>`).join("");
  scanListe.querySelectorAll("[data-scan]").forEach((b) => b.addEventListener("click", () => scanUebernehmen(b.dataset.scan)));
  scanListe.querySelectorAll("[data-scanweg]").forEach((b) => b.addEventListener("click", () => scanEintragErledigt(b.dataset.scanweg, "verworfen")));
}
async function scanUebernehmen(id, auto = false) {
  const x = scanEintraege.find((e) => e.id === id);
  if (!x) return;
  const hinweis = auto ? " Es liegt im Feld „Vom Scanner“ bereit." : "";
  if (!session.fahrtId) { showToast("📱 Ticket vom Scanner: " + x.name + ". Diese Kasse übt ohne Verbindung – zum Übernehmen mit der Übungsfahrt öffnen."); return; }
  if (x.fahrtId !== session.fahrtId) { showToast(`📱 ${x.name}: Das Ticket gilt für ${x.fahrtId}, diese Kasse ist auf ${session.fahrtId} geöffnet.` + hinweis); return; }
  const r = reservierungen.find((q) => q.id === x.reservierungId);
  if (!r) { showToast(`📱 ${x.name}: Die Online-Bestellung ist nicht (mehr) als angemeldet vorhanden – schon gebucht?` + hinweis); return; }
  gewaehlteRes = null; // sicherstellen, dass selectRes neu auswählt statt abzuwählen
  selectRes(r.id, "online");
  showToast(`📱 ${x.name}: Online-Ticket vom Scanner übernommen – „Kauf abschließen“ zählt die Plätze als besetzt.`);
  try { await updateDoc(doc(db, SCHULUNG_SCAN, auth.currentUser.uid, "eintraege", id), { status: "uebernommen" }); } catch (e) { /* nur Komfort */ }
}
// Eintrag(e) zu einer Online-Bestellung abhaken (nach dem Verbuchen oder per "Verwerfen")
async function scanEintragErledigt(id, status) {
  const uid = auth.currentUser && auth.currentUser.uid;
  if (!istSchulung() || !uid) return;
  try { await updateDoc(doc(db, SCHULUNG_SCAN, uid, "eintraege", id), { status }); } catch (e) { /* kein Eintrag vorhanden – egal */ }
}

// Gebuchte Ticketarten einer (pretix-)Reservierung: { ra: 2, rk: 1, … } – nur bekannte Schlüssel, ganze Zahlen > 0
function leseTickets(t) {
  const out = {};
  if (t && typeof t === "object") {
    TICKET_TYPES.forEach((tt) => { if (Number.isInteger(t[tt.key]) && t[tt.key] > 0) out[tt.key] = t[tt.key]; });
  }
  return out;
}
function ticketsText(t) {
  return TICKET_TYPES.filter((tt) => t && t[tt.key]).map((tt) => `${t[tt.key]}× ${tt.label}`).join(", ");
}

function selectRes(id, modus) {
  const r = reservierungen.find((x) => x.id === id);
  if (!r) return;
  if (gewaehlteRes && gewaehlteRes.id === r.id) {
    gewaehlteRes = null;
    if (resModus === "gruppe") gruppenQty = { ge: 0, gk: 0 }; else onlineQty = {};
  } else {
    gewaehlteRes = r; resModus = modus;
    if (modus === "gruppe") {
      const kinder = r.kinder != null ? r.kinder : 0;
      const erw = r.erwachsene != null ? r.erwachsene : Math.max(0, r.anzahl - kinder);
      gruppenQty = { ge: erw, gk: kinder };
    } else {
      gruppenQty = { ge: 0, gk: 0 };
      onlineQty = { ...(r.tickets || {}) }; // gebuchte Ticketarten automatisch übernehmen
      famKinder = {};
      const famKeys = TICKET_TYPES.filter((t) => t.kategorie === "familien" && onlineQty[t.key]).map((t) => t.key);
      if (famKeys.length === 1 && r.kinder != null) {
        const einzelKinder = TICKET_TYPES.filter((t) => t.kategorie === "einzelperson" && /Kind/.test(t.label)).reduce((a, t) => a + (onlineQty[t.key] || 0), 0);
        const famKinderGesamt = Math.max(0, r.kinder - einzelKinder);
        famKinder["o_" + famKeys[0]] = Math.min(onlineQty[famKeys[0]], Math.max(0, famKinderGesamt - 2 * onlineQty[famKeys[0]]));
      }
      if (Object.keys(onlineQty).length) setVtab("online");
    }
  }
  renderResPanel();
  renderOnlineList();
  renderSaleList();
  updateRgDisplay();
}

function renderResPanel() {
  const verfuegbar = !!fahrtRef || istSchulung();
  resPanel.classList.toggle("hidden", !verfuegbar);
  resPanelOnline.classList.toggle("hidden", !verfuegbar || !onlineAktiv());
  const zeile = (r) => {
    const aufteilung = (r.erwachsene != null || r.kinder != null) ? ` (${r.erwachsene || 0} Erw. / ${r.kinder || 0} Kinder)` : "";
    const gew = gewaehlteRes && gewaehlteRes.id === r.id;
    return `<li class="sale-row res-row${gew ? " res-gewaehlt" : ""}">
      <div><span class="sale-name">${escapeHtml(r.name)}</span>
      <span class="sale-price">angemeldet: ${r.anzahl} Personen${aufteilung}${r.tickets && Object.keys(r.tickets).length ? " · " + escapeHtml(ticketsText(r.tickets)) : ""}</span></div>
      <button type="button" class="btn ${gew ? "btn-ghost" : "btn-brass"} btn-small" data-res="${r.id}">${gew ? "Abwählen" : "Auswählen"}</button>
    </li>`;
  };
  const gruppen = reservierungen.filter((r) => r.art !== "online");
  const online = reservierungen.filter((r) => r.art === "online");
  resListe.innerHTML = (gruppen.length ? gruppen.map(zeile).join("") : '<li class="activity-empty">Keine Gruppen angemeldet.</li>')
    + (gewaehlteRes && resModus === "gruppe" ? `<li class="rg-hint">Tatsächliche Anzahl unten bei „Gruppe Erwachsene“ / „Gruppe Kind“ anpassen und den Einzelpreis eintragen. Beim Abschluss wird die Gruppe in der Fahrgastzählapp als angekommen abgehakt und mit der tatsächlichen Zahl gezählt.</li>` : "");
  resListeOnline.innerHTML = (online.length ? online.map(zeile).join("") : '<li class="activity-empty">Keine Online-Bestellungen angemeldet.</li>')
    + (gewaehlteRes && resModus === "online" ? `<li class="rg-hint">Tickets unten bei „Online-Tickets (pretix)“ eintragen. Beim Abschluss wird die Bestellung als angekommen abgehakt und die Plätze als besetzt gezählt.</li>` : "");
  resListe.querySelectorAll("button[data-res]").forEach((btn) => btn.addEventListener("click", () => selectRes(btn.dataset.res, "gruppe")));
  resListeOnline.querySelectorAll("button[data-res]").forEach((btn) => btn.addEventListener("click", () => selectRes(btn.dataset.res, "online")));
}


// Diagnose: Tippen auf die Platzanzeige zeigt die Rohdaten (zum Vergleich mit der Fahrgastzählapp)
platzBar.addEventListener("click", () => {
  const b = fahrtDaten ? berechneFrei(fahrtDaten) : null;
  const txt = JSON.stringify({
    appVersion: APP_VERSION,
    fahrt: fahrtDaten ? { sitzplaetze: fahrtDaten.sitzplaetze, einzelperson: fahrtDaten.einzelperson, familien: fahrtDaten.familien, gruppen: fahrtDaten.gruppen, erwachsene: fahrtDaten.erwachsene, kinder: fahrtDaten.kinder, wagen: fahrtDaten.wagen } : null,
    sitzplatzReservePct: reservePct, neustadtReserveFuerLambrecht: neustadtReserve, lambrechtGezaehlt,
    reserviert: reserviertSumme(), standort: session.standort, berechnet: b
  }, null, 1);
  let pre = document.getElementById("platzDiag");
  if (pre) { pre.remove(); return; }
  pre = document.createElement("pre");
  pre.id = "platzDiag";
  pre.style.cssText = "white-space:pre-wrap;font-size:.75rem;background:#f4f4f4;padding:8px;border-radius:8px;margin:0 0 12px;user-select:all";
  pre.textContent = txt;
  platzBar.after(pre);
});


// Sichtbare Versionsangabe unten auf der Seite (zeigt, ob wirklich die neue Datei geladen wurde)
const APP_VERSION = "2026-12-16-v29";
(function () {
  const v = document.createElement("div");
  v.textContent = "App-Version " + APP_VERSION;
  v.style.cssText = "text-align:center;font-size:.7rem;opacity:.5;padding:8px 0 90px";
  document.body.appendChild(v);
})();


// ===========================================================
// DIENSTPLAN (Kassen-/Verkaufsdienst)
// Collections: mitarbeiter, dienstplan, dienste, verfuegbarkeit (siehe firestore.rules)
// ===========================================================
const dpName = el("dpName");
const dpNameSpeichern = el("dpNameSpeichern");
const dpStandortGroup = el("dpStandortGroup");
const dpWarnung = el("dpWarnung");
const dpMeine = el("dpMeine");
const dpVertretung = el("dpVertretung");
const dpTage = el("dpTage");

const DP_STANDARD_BEDARF = 2;
const DP_GRUNDZUG_SITZE = 300; // Grundzug beim Anlegen einer Fahrt aus dem Dienstplan
const dpKalender = el("dpKalender");
const dpZeitenBox = el("dpZeiten");
const DP_STATUS_TEXT = { kann: "kann", vielleicht: "vielleicht", kannnicht: "kann nicht" };
let dpStandort = null;
let dpUnsubs = [];
let dpMitarbeiter = [];   // {uid, name}
let dpPlaene = {};        // docId -> {fahrtag, standort, bedarf, notiz}
let dpDienste = [];       // {id, fahrtag, standort, uid, name, von, bis, vertretungGesucht}
let dpVerf = [];          // {id, fahrtag, standort, uid, name, status, notiz}
let dpFahrten = {};       // fahrtag -> [zug-Namen]
let dpFahrtDocs = [];     // Fahrten aus der Fahrgastzählapp (mit id, zug, sitzplaetze)
let dpMonat = null;       // 'YYYY-MM' des angezeigten Kalendermonats
let dpAuswahl = null;     // ausgewählter Tag 'YYYY-MM-DD'
let dpZeiten = {};        // Dienstzeiten: id (art_zug_standort) -> {von, bis}
let dpZeitenArt = "regel"; // im Admin-Editor gewählte Fahrtart
const DP_ARTEN = {
  regel: { name: "Regelfahrtag", kurz: "R" },
  wein: { name: "Weinzugfahrt", kurz: "W" },
  nikolaus: { name: "Nikolausfahrt", kurz: "N" },
  sonder: { name: "Sonderfahrt", kurz: "S" }
};
function dpTagArt(tag) {
  const f = dpFahrtDocs.find((x) => x.fahrtag === tag && DP_ARTEN[x.fahrtart]);
  return f ? f.fahrtart : "regel";
}
// Dienstzeit für einen Tag/Standort: frühester Beginn und spätestes Ende aller Züge des Tages
function dpTagZeit(tag, standort) {
  const art = dpTagArt(tag);
  let von = "", bis = "";
  dpFahrtDocs.filter((f) => f.fahrtag === tag).forEach((f) => {
    const z = dpZeiten[`${art}_${f.zug}_${standort}`];
    if (!z) return;
    if (z.von && (!von || z.von < von)) von = z.von;
    if (z.bis && (!bis || z.bis > bis)) bis = z.bis;
  });
  return { von, bis };
}

function dpWochentag(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}
const DP_ZUG_NAME = { d3: "D3", d4: "D4", d5: "D5", d6: "D6", sonderzug: "Sonderzug" };

function starteDienstplan() {
  stoppeDienstplan();
  dpStandort = (session && session.standort && !istSchulung() && session.standort) || dpStandort || "neustadt";
  dpStandortGroup.querySelectorAll(".toggle-btn").forEach((b) => b.classList.toggle("active", b.dataset.standort === dpStandort));
  const heute = berlinHeute().slice(0, 7) + "-01"; // ab Monatsanfang, damit der laufende Monat komplett sichtbar ist
  if (!dpMonat) dpMonat = berlinHeute().slice(0, 7);

  dpUnsubs.push(onSnapshot(collection(db, "mitarbeiter"), (snap) => {
    dpMitarbeiter = snap.docs.map((d) => ({ uid: d.id, name: d.data().name || "" })).filter((m) => m.name)
      .sort((a, b) => a.name.localeCompare(b.name, "de"));
    const ich = dpMitarbeiter.find((m) => m.uid === currentUid);
    if (ich && document.activeElement !== dpName) dpName.value = ich.name;
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(query(collection(db, "dienstplan"), where("fahrtag", ">=", heute)), (snap) => {
    dpPlaene = {};
    snap.docs.forEach((d) => { dpPlaene[d.id] = d.data(); });
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(query(collection(db, "dienste"), where("fahrtag", ">=", heute)), (snap) => {
    dpDienste = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(query(collection(db, "verfuegbarkeit"), where("fahrtag", ">=", heute)), (snap) => {
    dpVerf = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDienstplan();
  }, () => {}));

  dpUnsubs.push(onSnapshot(collection(db, "dienstzeiten"), (snap) => {
    dpZeiten = {};
    snap.docs.forEach((d) => { dpZeiten[d.id] = d.data(); });
    renderDienstplan();
  }, () => {}));

  // Fahrtage aus der Fahrgastzählapp (nur zur Anzeige der Züge und als Tagesvorschlag)
  dpUnsubs.push(onSnapshot(query(collection(db, "fahrten"), where("fahrtag", ">=", heute)), (snap) => {
    dpFahrten = {};
    dpFahrtDocs = [];
    snap.docs.forEach((d) => {
      const x = d.data();
      if (!x.fahrtag) return;
      dpFahrtDocs.push({ id: d.id, ...x });
      (dpFahrten[x.fahrtag] = dpFahrten[x.fahrtag] || []).push(DP_ZUG_NAME[x.zug] || x.zug || "Zug");
    });
    renderDienstplan();
  }, () => {}));
}

function stoppeDienstplan() {
  dpUnsubs.forEach((u) => u && u());
  dpUnsubs = [];
}

dpStandortGroup.addEventListener("click", (e) => {
  const b = e.target.closest(".toggle-btn");
  if (!b) return;
  dpStandort = b.dataset.standort;
  dpStandortGroup.querySelectorAll(".toggle-btn").forEach((x) => x.classList.toggle("active", x === b));
  renderDienstplan();
});

dpNameSpeichern.addEventListener("click", async () => {
  const name = dpName.value.trim();
  if (!name) { showToast("Bitte einen Namen eingeben."); return; }
  try {
    await setDoc(doc(db, "mitarbeiter", currentUid), { name, email: auth.currentUser?.email || "", aktualisiert: serverTimestamp() }, { merge: true });
    showToast("Name gespeichert.");
  } catch (err) { showToast("Fehler: " + err.message); }
});

function dpMeinName() {
  const ich = dpMitarbeiter.find((m) => m.uid === currentUid);
  return (ich && ich.name) || dpName.value.trim();
}

function dpTageFuerStandort(standort) {
  const tage = new Set();
  Object.values(dpPlaene).forEach((p) => { if (p.standort === standort) tage.add(p.fahrtag); });
  dpDienste.forEach((d) => { if (d.standort === standort) tage.add(d.fahrtag); });
  dpVerf.forEach((v) => { if (v.standort === standort) tage.add(v.fahrtag); });
  Object.keys(dpFahrten).forEach((t) => tage.add(t));
  return Array.from(tage).sort();
}

function dpTagStatus(tag) {
  const plan = dpPlaene[`${tag}_${dpStandort}`] || {};
  const bedarf = Number.isInteger(plan.bedarf) ? plan.bedarf : DP_STANDARD_BEDARF;
  const ist = dpDienste.filter((d) => d.fahrtag === tag && d.standort === dpStandort).length;
  return { bedarf, ist };
}

const DP_MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

function renderDpKalender(heute, fahrtage) {
  const [jahr, monat] = dpMonat.split("-").map(Number);
  const erster = new Date(Date.UTC(jahr, monat - 1, 1));
  const tageImMonat = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  const versatz = (erster.getUTCDay() + 6) % 7; // Montag = 0
  const aktuellerMonat = heute.slice(0, 7);
  let zellen = "";
  for (let i = 0; i < versatz; i++) zellen += '<div class="dp-kal-zelle dp-kal-leer"></div>';
  for (let t = 1; t <= tageImMonat; t++) {
    const tag = `${dpMonat}-${String(t).padStart(2, "0")}`;
    const istFahrtag = fahrtage.has(tag);
    const vergangen = tag < heute;
    const zuege = dpFahrten[tag] || [];
    let chip = "";
    if (istFahrtag) {
      const { bedarf, ist } = dpTagStatus(tag);
      const cls = ist < bedarf ? "dp-chip-bad" : ist > bedarf ? "dp-chip-warn" : "dp-chip-ok";
      chip = `<span class="dp-chip ${cls}">${ist}/${bedarf}</span>`;
    }
    const ichDa = dpDienste.some((d) => d.fahrtag === tag && d.standort === dpStandort && d.uid === currentUid);
    const klassen = ["dp-kal-zelle"];
    const art = dpTagArt(tag);
    if (istFahrtag) klassen.push("dp-kal-fahrtag", "dp-art-" + art);
    if (vergangen) klassen.push("dp-kal-vorbei");
    if (tag === heute) klassen.push("dp-kal-heute");
    if (tag === dpAuswahl) klassen.push("dp-kal-gewaehlt");
    zellen += `<button type="button" class="${klassen.join(" ")}" data-dp-tag="${tag}">
      <span class="dp-kal-nr">${t}${ichDa ? ' <span title="Du bist eingeplant">★</span>' : ""}${istFahrtag && fahrtage.has(tag) && dpFahrtDocs.some((x) => x.fahrtag === tag) ? ` <span class="dp-art-badge" title="${DP_ARTEN[art].name}">${DP_ARTEN[art].kurz}</span>` : ""}</span>
      ${zuege.length ? `<span class="dp-kal-zug">🚂 ${escapeHtml(zuege.join(", "))}</span>` : ""}
      ${chip}
    </button>`;
  }
  dpKalender.innerHTML = `<div class="dp-kal-kopf">
      <button type="button" class="btn btn-ghost btn-small" data-dp-monat="-1" ${dpMonat <= aktuellerMonat ? "disabled" : ""}>◀</button>
      <strong>${DP_MONATE[monat - 1]} ${jahr}</strong>
      <button type="button" class="btn btn-ghost btn-small" data-dp-monat="1">▶</button>
    </div>
    <div class="dp-kal-raster">
      ${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((w) => `<div class="dp-kal-wt">${w}</div>`).join("")}
      ${zellen}
    </div>
    <p class="rg-hint">${Object.values(DP_ARTEN).map((a, i) => `<span class="dp-art-badge dp-leg-${Object.keys(DP_ARTEN)[i]}">${a.kurz}</span> ${a.name}`).join(" · ")}<br>🚂 = Fahrt aus der Fahrgastzählapp · Zahl = eingeplant/Bedarf in ${STANDORT_LABEL[dpStandort]} · ★ = du bist eingeplant</p>`;
}

function renderDpTag(tag, heute) {
  const planId = `${tag}_${dpStandort}`;
  const { bedarf, ist } = dpTagStatus(tag);
  const vergangen = tag < heute;
  const dienste = dpDienste.filter((d) => d.fahrtag === tag && d.standort === dpStandort)
    .sort((a, b) => (a.von || "").localeCompare(b.von || "") || a.name.localeCompare(b.name, "de"));
  const verf = dpVerf.filter((v) => v.fahrtag === tag && v.standort === dpStandort);
  const meineVerf = verf.find((v) => v.uid === currentUid);
  const chipCls = ist < bedarf ? "dp-chip-bad" : ist > bedarf ? "dp-chip-warn" : "dp-chip-ok";
  const eingeplantUids = new Set(dienste.map((d) => d.uid));
  const fahrten = dpFahrtDocs.filter((f) => f.fahrtag === tag).sort((a, b) => (a.zug || "").localeCompare(b.zug || ""));

  const fahrtZeilen = fahrten.length ? fahrten.map((f) => `<li>
      <span class="activity-desc">🚂 ${escapeHtml(DP_ZUG_NAME[f.zug] || f.zug || "Zug")} · ${f.sitzplaetze || 0} Sitzplätze${(() => { const z = dpZeiten[`${dpTagArt(tag)}_${f.zug}_${dpStandort}`]; return z && (z.von || z.bis) ? ` · Dienst ${STANDORT_LABEL[dpStandort]}: ${escapeHtml(z.von || "?")}–${escapeHtml(z.bis || "?")}` : ""; })()}</span>
      ${istAdminUser && !vergangen ? `<button type="button" class="btn btn-ghost btn-small" data-dp="sitzplaetze" data-id="${f.id}">Sitzplätze ändern</button>` : ""}
      ${istAdminUser && !vergangen ? `<button type="button" class="activity-storno-btn" data-dp="fahrt-loeschen" data-id="${f.id}">Fahrt löschen</button>` : ""}
    </li>`).join("") : '<li class="activity-empty">Für diesen Tag gibt es noch keine Fahrt in der Fahrgastzählapp.</li>';

  const artAktuell = dpTagArt(tag);
  const fahrtAnlegen = istAdminUser && !vergangen ? `<div class="dp-admin">
      <select id="dpArtWahl" aria-label="Fahrtart">
        ${Object.entries(DP_ARTEN).map(([k, a]) => `<option value="${k}" ${k === artAktuell ? "selected" : ""}>${a.name}</option>`).join("")}
      </select>
      ${fahrten.length ? `<button type="button" class="btn btn-ghost btn-small" data-dp="art-setzen" data-tag="${tag}">Art übernehmen</button>` : ""}
      <select id="dpZugWahl" aria-label="Zug">
        ${Object.entries(DP_ZUG_NAME).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}
      </select>
      <button type="button" class="btn btn-brass btn-small" data-dp="fahrt-anlegen" data-tag="${tag}">+ Fahrt anlegen (Grundzug, ${DP_GRUNDZUG_SITZE} Sitzplätze)</button>
    </div>` : "";

  const dienstZeilen = dienste.length ? dienste.map((d) => `<li>
      <span class="activity-desc">${escapeHtml(d.name)}${d.von ? " · " + escapeHtml(d.von) + (d.bis ? "–" + escapeHtml(d.bis) : "") : ""}${d.vertretungGesucht ? ' <span class="dp-chip dp-chip-warn">Vertretung gesucht</span>' : ""}</span>
      ${!vergangen && d.uid === currentUid ? `<button type="button" class="btn btn-ghost btn-small" data-dp="vertretung" data-id="${d.id}">${d.vertretungGesucht ? "Suche beenden" : "Vertretung suchen"}</button>` : ""}
      ${!vergangen && d.uid !== currentUid && d.vertretungGesucht ? `<button type="button" class="btn btn-brass btn-small" data-dp="uebernehmen" data-id="${d.id}">Übernehmen</button>` : ""}
      ${istAdminUser && !vergangen ? `<button type="button" class="activity-storno-btn" data-dp="entfernen" data-id="${d.id}">Entfernen</button>` : ""}
    </li>`).join("") : '<li class="activity-empty">Noch niemand eingeplant.</li>';

  const verfZeilen = verf.length ? verf.sort((a, b) => a.name.localeCompare(b.name, "de")).map((v) => `<span class="dp-chip dp-v-${v.status}" title="${escapeHtml(v.notiz || "")}">${escapeHtml(v.name)}: ${DP_STATUS_TEXT[v.status] || v.status}${v.notiz ? " ✎" : ""}</span>`).join(" ")
    : '<span class="opt">Noch keine Rückmeldungen.</span>';

  const adminZeile = istAdminUser && !vergangen ? `<div class="dp-admin">
      <select data-dp-person="${planId}">
        <option value="">Person einplanen…</option>
        ${dpMitarbeiter.filter((m) => !eingeplantUids.has(m.uid)).map((m) => {
          const v = verf.find((x) => x.uid === m.uid);
          return `<option value="${m.uid}">${escapeHtml(m.name)}${v ? " (" + DP_STATUS_TEXT[v.status] + ")" : ""}</option>`;
        }).join("")}
      </select>
      <input type="time" data-dp-von="${planId}" title="von (optional)">
      <input type="time" data-dp-bis="${planId}" title="bis (optional)">
      <button type="button" class="btn btn-brass btn-small" data-dp="einplanen" data-tag="${tag}">Einplanen</button>
      <span class="dp-bedarf">Bedarf
        <button type="button" class="sale-step-btn dp-step" data-dp="bedarf" data-tag="${tag}" data-delta="-1">−</button>
        <strong>${bedarf}</strong>
        <button type="button" class="sale-step-btn dp-step" data-dp="bedarf" data-tag="${tag}" data-delta="1">+</button>
      </span>
    </div>` : "";

  const verfMeine = !vergangen ? `<div class="dp-verf-meine">
        <span>Ich:</span>
        ${["kann", "vielleicht", "kannnicht"].map((st) => `<button type="button" class="btn btn-small ${meineVerf && meineVerf.status === st ? "btn-brass" : "btn-ghost"}" data-dp="verf" data-tag="${tag}" data-status="${st}">${DP_STATUS_TEXT[st]}</button>`).join("")}
        ${meineVerf ? `<button type="button" class="btn btn-ghost btn-small" data-dp="verf-weg" data-tag="${tag}">zurücknehmen</button>` : ""}
      </div>` : "";

  return `<div class="panel dp-tag">
    <div class="panel-head">
      <h2>${dpWochentag(tag)}, ${formatDateDE(tag)}${fahrten.length ? ` <span class="dp-art-badge dp-leg-${artAktuell}">${DP_ARTEN[artAktuell].kurz}</span> <small>${DP_ARTEN[artAktuell].name}</small>` : ""}</h2>
      <span class="dp-chip ${chipCls}">${ist}/${bedarf} besetzt · ${STANDORT_LABEL[dpStandort]}</span>
    </div>
    <ul class="dp-liste">${fahrtZeilen}</ul>
    ${fahrtAnlegen}
    <div class="dp-verf-kopf">Dienst Kasse ${STANDORT_LABEL[dpStandort]}</div>
    <ul class="dp-liste">${dienstZeilen}</ul>
    ${adminZeile}
    <div class="dp-verf">
      <div class="dp-verf-kopf">Verfügbarkeit</div>
      <div class="dp-verf-liste">${verfZeilen}</div>
      ${verfMeine}
    </div>
  </div>`;
}

function renderDpZeiten() {
  const box = dpZeitenBox;
  box.classList.toggle("hidden", !istAdminUser);
  if (!istAdminUser) return;
  if (box.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return; // Eingabe nicht überschreiben
  box.innerHTML = `<details class="panel"><summary><strong>Dienstzeiten festlegen</strong> (${STANDORT_LABEL[dpStandort]})</summary>
    <p class="rg-hint">Je Fahrtart und Zug. Beim Einplanen (auch automatisch bei „Kann") werden diese Zeiten übernommen.</p>
    <div class="dp-admin"><select id="dpZeitenArtWahl" aria-label="Fahrtart">
      ${Object.entries(DP_ARTEN).map(([k, a]) => `<option value="${k}" ${k === dpZeitenArt ? "selected" : ""}>${a.name}</option>`).join("")}
    </select></div>
    <ul class="dp-liste">${Object.entries(DP_ZUG_NAME).map(([zug, name]) => {
      const z = dpZeiten[`${dpZeitenArt}_${zug}_${dpStandort}`] || {};
      return `<li><span class="activity-desc">${name}</span>
        <input type="time" data-zv="${zug}" value="${escapeHtml(z.von || "")}" title="von"> –
        <input type="time" data-zb="${zug}" value="${escapeHtml(z.bis || "")}" title="bis"></li>`;
    }).join("")}</ul>
    <button type="button" class="btn btn-brass btn-small" data-dp="zeiten-speichern">Speichern</button>
  </details>`;
}
dpZeitenBox.addEventListener("change", (e) => {
  if (e.target.id === "dpZeitenArtWahl") { dpZeitenArt = e.target.value; document.activeElement.blur(); renderDpZeiten(); }
});

function renderDienstplan() {
  if (!dpStandort) return;
  const heute = berlinHeute();
  const meinName = dpMeinName();
  if (!dpMonat) dpMonat = heute.slice(0, 7);

  // ---- Meine Dienste (alle Standorte, kommende Tage)
  const meine = dpDienste.filter((d) => d.uid === currentUid && d.fahrtag >= heute).sort((a, b) => a.fahrtag.localeCompare(b.fahrtag));
  dpMeine.innerHTML = meine.length ? meine.map((d) => `<li>
      <span class="dp-datum">${dpWochentag(d.fahrtag).slice(0, 2)}., ${formatDateDE(d.fahrtag)}</span>
      <span class="activity-desc">${STANDORT_LABEL[d.standort] || d.standort}${d.von ? " · " + escapeHtml(d.von) + (d.bis ? "–" + escapeHtml(d.bis) : "") : ""}${d.vertretungGesucht ? ' · <strong class="dp-chip dp-chip-warn">Vertretung gesucht</strong>' : ""}</span>
      <button type="button" class="btn btn-ghost btn-small" data-dp="vertretung" data-id="${d.id}">${d.vertretungGesucht ? "Suche beenden" : "Vertretung suchen"}</button>
    </li>`).join("") : '<li class="activity-empty">Du bist noch nicht eingeplant.</li>';

  // ---- Offene Vertretungen (alle Standorte)
  const offen = dpDienste.filter((d) => d.vertretungGesucht && d.fahrtag >= heute).sort((a, b) => a.fahrtag.localeCompare(b.fahrtag));
  dpVertretung.innerHTML = offen.length ? offen.map((d) => `<li>
      <span class="dp-datum">${dpWochentag(d.fahrtag).slice(0, 2)}., ${formatDateDE(d.fahrtag)}</span>
      <span class="activity-desc">${STANDORT_LABEL[d.standort] || d.standort} · bisher ${escapeHtml(d.name)}</span>
      ${d.uid === currentUid ? '<span class="activity-time">dein Dienst</span>' : `<button type="button" class="btn btn-brass btn-small" data-dp="uebernehmen" data-id="${d.id}">Übernehmen</button>`}
    </li>`).join("") : '<li class="activity-empty">Aktuell sucht niemand eine Vertretung.</li>';

  // ---- Kalender + gewählter Tag
  const fahrtage = new Set(dpTageFuerStandort(dpStandort));
  if (!dpAuswahl) {
    const naechster = Array.from(fahrtage).sort().find((t) => t >= heute);
    if (naechster) { dpAuswahl = naechster; dpMonat = naechster.slice(0, 7); }
  }
  renderDpKalender(heute, fahrtage);
  renderDpZeiten();
  dpTage.innerHTML = dpAuswahl ? renderDpTag(dpAuswahl, heute)
    : '<div class="panel"><p class="activity-empty">Tippe im Kalender auf einen Tag.' + (istAdminUser ? " Admins können dort eine Fahrt anlegen." : "") + "</p></div>";

  const unterbesetzt = Array.from(fahrtage).filter((t) => t >= heute).filter((t) => { const s = dpTagStatus(t); return s.ist < s.bedarf; }).length;
  const warn = [];
  if (!meinName) warn.push("Bitte oben deinen Namen eintragen und speichern, damit du eingeplant werden kannst.");
  if (unterbesetzt) warn.push(`${unterbesetzt} kommende${unterbesetzt === 1 ? "r Fahrtag ist" : " Fahrtage sind"} in ${STANDORT_LABEL[dpStandort]} noch unterbesetzt.`);
  dpWarnung.classList.toggle("hidden", !warn.length);
  dpWarnung.innerHTML = warn.map((w) => "⚠️ " + escapeHtml(w)).join("<br>");
}

// ---- Aktionen (Event-Delegation für den ganzen Tab)
el("tab-dienstplan").addEventListener("click", async (e) => {
  const monatBtn = e.target.closest("[data-dp-monat]");
  if (monatBtn && !monatBtn.disabled) {
    const [j, m] = dpMonat.split("-").map(Number);
    const d = new Date(Date.UTC(j, m - 1 + Number(monatBtn.dataset.dpMonat), 1));
    dpMonat = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    renderDienstplan();
    return;
  }
  const tagBtn = e.target.closest("[data-dp-tag]");
  if (tagBtn) { dpAuswahl = tagBtn.dataset.dpTag; renderDienstplan(); return; }
  const btn = e.target.closest("[data-dp]");
  if (!btn) return;
  const aktion = btn.dataset.dp;
  const tag = btn.dataset.tag;
  try {
    if (aktion === "verf" || aktion === "verf-weg") {
      const name = dpMeinName();
      if (!name) { showToast("Bitte zuerst oben deinen Namen speichern."); return; }
      const id = `${tag}_${dpStandort}_${currentUid}`;
      const autoId = `auto_${id}`;
      const autoWeg = async () => {
        const a = dpDienste.find((d) => d.id === autoId && d.auto === true && d.uid === currentUid);
        if (a) await deleteDoc(doc(db, "dienste", autoId));
      };
      if (aktion === "verf-weg") { await deleteDoc(doc(db, "verfuegbarkeit", id)); await autoWeg(); return; }
      let notiz = "";
      if (btn.dataset.status !== "kann") notiz = (prompt("Optionaler Hinweis (z. B. ab 12 Uhr möglich) – leer lassen für keinen:") || "").trim().slice(0, 100);
      await setDoc(doc(db, "verfuegbarkeit", id), { fahrtag: tag, standort: dpStandort, uid: currentUid, name, status: btn.dataset.status, notiz, aktualisiert: serverTimestamp() });
      // „Kann" = wird automatisch eingeplant; jede andere Antwort nimmt die automatische Einplanung zurück
      if (btn.dataset.status === "kann") {
        const schonDa = dpDienste.some((d) => d.fahrtag === tag && d.standort === dpStandort && d.uid === currentUid);
        if (!schonDa) {
          await setDoc(doc(db, "dienste", autoId), { fahrtag: tag, standort: dpStandort, uid: currentUid, name, von: dpTagZeit(tag, dpStandort).von, bis: dpTagZeit(tag, dpStandort).bis, vertretungGesucht: false, auto: true, erstelltVon: currentUid, erstellt: serverTimestamp() });
          showToast("Du bist eingeplant.");
        }
      } else {
        await autoWeg();
      }
    } else if (aktion === "fahrt-anlegen" && istAdminUser) {
      const zug = el("dpZugWahl").value;
      const fahrtRef2 = doc(db, "fahrten", `${tag}_${zug}`);
      if ((await getDoc(fahrtRef2)).exists()) { showToast("Diese Fahrt gibt es schon."); return; }
      await setDoc(fahrtRef2, {
        fahrtag: tag, zug, sitzplaetze: DP_GRUNDZUG_SITZE,
        einzelperson: 0, familien: 0, gruppen: 0, wagen: [],
        fahrtart: el("dpArtWahl").value,
        erstellt: serverTimestamp(), aktualisiert: serverTimestamp()
      });
      // alle Fahrten eines Tages haben dieselbe Art
      for (const f of dpFahrtDocs.filter((x) => x.fahrtag === tag && x.fahrtart !== el("dpArtWahl").value)) {
        await updateDoc(doc(db, "fahrten", f.id), { fahrtart: el("dpArtWahl").value });
      }
      const planId = `${tag}_${dpStandort}`;
      if (!dpPlaene[planId]) await setDoc(doc(db, "dienstplan", planId), { fahrtag: tag, standort: dpStandort, bedarf: DP_STANDARD_BEDARF }, { merge: true });
      showToast(`Fahrt angelegt (Grundzug, ${DP_GRUNDZUG_SITZE} Sitzplätze).`);
    } else if (aktion === "fahrt-loeschen" && istAdminUser) {
      const f = dpFahrtDocs.find((x) => x.id === btn.dataset.id);
      if (!f) return;
      const gezaehlt = (f.einzelperson || 0) + (f.familien || 0) + (f.gruppen || 0);
      const text = `Fahrt ${DP_ZUG_NAME[f.zug] || f.zug} am ${formatDateDE(f.fahrtag)} wirklich löschen?`
        + (gezaehlt > 0 ? `\n\nACHTUNG: In der Fahrgastzählapp sind für diese Fahrt schon Fahrgäste gezählt. Diese Zählung geht verloren.` : "")
        + "\n\nDas kann nicht rückgängig gemacht werden.";
      if (!confirm(text)) return;
      await deleteDoc(doc(db, "fahrten", f.id));
      showToast("Fahrt gelöscht.");
    } else if (aktion === "art-setzen" && istAdminUser) {
      const art = el("dpArtWahl").value;
      for (const f of dpFahrtDocs.filter((x) => x.fahrtag === tag)) {
        await updateDoc(doc(db, "fahrten", f.id), { fahrtart: art, aktualisiert: serverTimestamp() });
      }
      showToast("Fahrtart: " + DP_ARTEN[art].name);
    } else if (aktion === "zeiten-speichern" && istAdminUser) {
      const art = dpZeitenArt;
      for (const zug of Object.keys(DP_ZUG_NAME)) {
        const v = el("dpZeiten").querySelector(`input[data-zv="${zug}"]`).value;
        const b = el("dpZeiten").querySelector(`input[data-zb="${zug}"]`).value;
        const zid = `${art}_${zug}_${dpStandort}`;
        if (!v && !b) { if (dpZeiten[zid]) await deleteDoc(doc(db, "dienstzeiten", zid)); continue; }
        await setDoc(doc(db, "dienstzeiten", zid), { fahrtart: art, zug, standort: dpStandort, von: v, bis: b });
      }
      showToast("Dienstzeiten gespeichert.");
    } else if (aktion === "sitzplaetze" && istAdminUser) {
      const f = dpFahrtDocs.find((x) => x.id === btn.dataset.id);
      if (!f) return;
      const eingabe = prompt(`Sitzplätze für ${DP_ZUG_NAME[f.zug] || f.zug} am ${formatDateDE(f.fahrtag)}:`, String(f.sitzplaetze || DP_GRUNDZUG_SITZE));
      if (eingabe === null) return;
      const n = parseInt(eingabe, 10);
      if (!(n > 0 && n <= 2000)) { showToast("Bitte eine gültige Zahl eingeben."); return; }
      await updateDoc(doc(db, "fahrten", f.id), { sitzplaetze: n, aktualisiert: serverTimestamp() });
      showToast("Sitzplätze geändert.");
    } else if (aktion === "vertretung") {
      const d = dpDienste.find((x) => x.id === btn.dataset.id);
      if (d) await updateDoc(doc(db, "dienste", d.id), { vertretungGesucht: !d.vertretungGesucht });
    } else if (aktion === "uebernehmen") {
      const d = dpDienste.find((x) => x.id === btn.dataset.id);
      const name = dpMeinName();
      if (!d) return;
      if (!name) { showToast("Bitte zuerst oben deinen Namen speichern."); return; }
      if (dpDienste.some((x) => x.fahrtag === d.fahrtag && x.standort === d.standort && x.uid === currentUid)) { showToast("Du bist an diesem Tag hier schon eingeplant."); return; }
      if (!confirm(`Dienst am ${formatDateDE(d.fahrtag)} in ${STANDORT_LABEL[d.standort] || d.standort} von ${d.name} übernehmen?`)) return;
      await updateDoc(doc(db, "dienste", d.id), { uid: currentUid, name, vertretungGesucht: false, uebernommenVon: d.name });
      showToast("Dienst übernommen.");
    } else if (aktion === "entfernen" && istAdminUser) {
      if (confirm("Person aus dem Dienst entfernen?")) await deleteDoc(doc(db, "dienste", btn.dataset.id));
    } else if (aktion === "einplanen" && istAdminUser) {
      const planId = `${tag}_${dpStandort}`;
      const sel = el("tab-dienstplan").querySelector(`select[data-dp-person="${planId}"]`);
      const person = dpMitarbeiter.find((m) => m.uid === (sel && sel.value));
      if (!person) { showToast("Bitte eine Person wählen."); return; }
      const von = el("tab-dienstplan").querySelector(`input[data-dp-von="${planId}"]`).value || dpTagZeit(tag, dpStandort).von;
      const bis = el("tab-dienstplan").querySelector(`input[data-dp-bis="${planId}"]`).value || dpTagZeit(tag, dpStandort).bis;
      await addDoc(collection(db, "dienste"), {
        fahrtag: tag, standort: dpStandort, uid: person.uid, name: person.name,
        von: von || "", bis: bis || "", vertretungGesucht: false, erstelltVon: currentUid, erstellt: serverTimestamp()
      });
      await setDoc(doc(db, "dienstplan", planId), { fahrtag: tag, standort: dpStandort, bedarf: (dpPlaene[planId] && dpPlaene[planId].bedarf) ?? DP_STANDARD_BEDARF }, { merge: true });
    } else if (aktion === "bedarf" && istAdminUser) {
      const planId = `${tag}_${dpStandort}`;
      const alt = (dpPlaene[planId] && Number.isInteger(dpPlaene[planId].bedarf)) ? dpPlaene[planId].bedarf : DP_STANDARD_BEDARF;
      const neu = Math.max(0, Math.min(30, alt + Number(btn.dataset.delta)));
      await setDoc(doc(db, "dienstplan", planId), { fahrtag: tag, standort: dpStandort, bedarf: neu }, { merge: true });
    }
  } catch (err) {
    showToast("Fehler: " + err.message);
  }
});


// ===========================================================
// Start-Bildschirm: Name zum Konto + Dienstplan ohne Kasse öffnen
// ===========================================================
const setupName = el("setupName");
const setupNameSpeichern = el("setupNameSpeichern");
const dienstplanOeffnenBtn = el("dienstplanOeffnenBtn");

async function ladeSetupName() {
  try {
    const snap = await getDoc(doc(db, "mitarbeiter", currentUid));
    if (snap.exists() && snap.data().name) {
      if (document.activeElement !== setupName) setupName.value = snap.data().name;
      if (!kasseInput.value.trim()) kasseInput.value = snap.data().name.slice(0, 24);
    }
  } catch (e) { /* ohne Namen weiter */ }
}

async function speichereMitarbeiterName(name) {
  await setDoc(doc(db, "mitarbeiter", currentUid), { name, email: auth.currentUser?.email || "", aktualisiert: serverTimestamp() }, { merge: true });
}

setupNameSpeichern.addEventListener("click", async () => {
  const name = setupName.value.trim();
  if (!name) { showSetupError("Bitte einen Namen eingeben."); return; }
  try {
    await speichereMitarbeiterName(name);
    showSetupError("");
    showSetupInfo("Name gespeichert.");
    if (!kasseInput.value.trim()) kasseInput.value = name.slice(0, 24);
  } catch (err) { showSetupError("Fehler: " + err.message); }
});

// Dienstplan ohne Kassensitzung: App-Bildschirm mit nur dem Dienstplan-Tab
dienstplanOeffnenBtn.addEventListener("click", async () => {
  const name = setupName.value.trim();
  if (name) { try { await speichereMitarbeiterName(name); } catch (e) { /* weiter */ } }
  document.body.classList.add("dp-only");
  changeSessionBtn.textContent = "← Zurück";
  setupScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");
  tabbar.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("hidden", b.dataset.tab !== "dienstplan"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-dienstplan"));
  tabbar.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === "dienstplan"));
  setConnStatus("online");
  dpStandort = (selectedStandort !== "schulung" && selectedStandort) || dpStandort || "neustadt";
  starteDienstplan();
});


// ===========================================================
// LERN-TUTORIAL (nur im Schulungsmodus)
// Jede Lektion besteht aus Schritten. Ein Schritt mit "check" geht von selbst weiter,
// sobald die Aktion erledigt ist; ohne "check" gibt es einen "Weiter"-Knopf.
// ===========================================================
let verkaufZaehler = 0, stornoZaehler = 0, endbestandKlicks = 0;
let tut = null;       // { id, schritte, i, startZaehler, scrollGemacht }
let tutTimer = null;
const tutQ = (sel) => document.querySelector(sel);
const tutTicket = (key) => (TICKET_TYPES.find((t) => t.key === key) || {}).label || key;
const tutPlusBtn = (key) => () => tutQ(`#saleList .sale-qty[data-key="${key}"]`)?.closest(".sale-row");

// Welcher Schnellwahl-Betrag passt zum Kunden? (kleinster Chip, der reicht)
function tutGegeben() {
  const euroBetrag = zuZahlenCents() / 100;
  const chip = [5, 10, 20, 50, 100].find((c) => c >= euroBetrag);
  return chip ? { val: String(chip), cents: chip * 100, label: chip + " €" } : { val: "passend", cents: null, label: "passend" };
}

const tutTabBtn = (t) => () => document.querySelector(`#tabbar .tab-btn[data-tab="${t}"]`);
const tutTabAktiv = (t) => () => el("tab-" + t).classList.contains("active");
const tutCents = (txt) => Math.round((parseFloat(String(txt).replace(/[^\d,]/g, "").replace(",", ".")) || 0) * 100);
endbestandSpeichern.addEventListener("click", () => { endbestandKlicks++; });

const TUT_LEKTIONEN = {
  bar: {
    titel: "Barverkauf",
    schritte: [
      { text: () => "Willkommen! Hier übst du einen <b>normalen Verkauf am Schalter</b> – ohne echtes Geld. Nichts, was du hier machst, landet im echten Kassenbuch.<br><br>Der Ablauf ist immer gleich: <b>1.</b> Tickets wählen · <b>2.</b> Geld vom Kunden nehmen · <b>3.</b> Rückgeld herausgeben · <b>4.</b> Kauf abschließen." },
      { tab: "fahrkarten", ziel: tutPlusBtn("ra"), check: () => (saleQty.ra || 0) === 3,
        text: () => `Eine Besuchergruppe möchte fahren: <b>3 Erwachsene und 1 Kind</b>, jeweils <b>Hin- und Rückfahrt</b>. (Für 2 Erwachsene mit Kindern gäbe es die Familienkarte – das üben wir in Lektion 5.)<br><br>Im Tab „Fahrkarten“ stehen alle Ticketarten. Tippe <b>3× auf das +</b> bei „${tutTicket("ra")}“.${(saleQty.ra || 0) > 3 ? "<br><b>Zu viele – korrigiere mit dem −.</b>" : ""}` },
      { tab: "fahrkarten", ziel: tutPlusBtn("rk"), check: () => (saleQty.ra || 0) === 3 && (saleQty.rk || 0) === 1,
        text: () => `Gut! Jetzt das Kind: Tippe <b>1× auf das +</b> bei „${tutTicket("rk")}“.${(saleQty.rk || 0) > 1 ? "<br><b>Zu viele – korrigiere mit dem −.</b>" : ""}` },
      { ziel: () => tutQ(`#tab-verkauf .chip[data-val="${tutGegeben().val}"]`), check: () => rgGegebenCents >= zuZahlenCents() && zuZahlenCents() > 0 && (tutGegeben().cents == null || rgGegebenCents === tutGegeben().cents),
        text: () => `Die App rechnet selbst zusammen: <b>Zu zahlen: ${euro(zuZahlenCents())}</b> (rechts im Kassenbon, am Handy in der Leiste unten).<br><br>Der Kunde gibt dir <b>${tutGegeben().label}</b>. Tippe unter „Gegeben“ auf den Schnellwahl-Knopf <b>${tutGegeben().label}</b>. (Mit dem Ziffernblock geht auch jeder andere Betrag.)` },
      { ziel: () => rgResult,
        text: () => `Jetzt zeigt dir die App das <b>Rückgeld: ${euro(Math.max(0, rgGegebenCents - zuZahlenCents()))}</b> und darunter, <b>welche Scheine und Münzen</b> du herausgeben sollst (günstigste Stückelung).<br><br>Gib dem Kunden das Rückgeld und zähle es vor.` },
      { ziel: () => rgVerbuchen, check: () => verkaufZaehler > tut.startZaehler,
        text: () => "Alles erledigt? Dann tippe auf <b>„Kauf abschließen“</b>. Erst damit wird der Verkauf gebucht – im Kassenbuch, im Verkaufsbericht und bei den Fahrgästen." },
      { text: () => "<b>Geschafft! 🎉</b> Der Verkauf steht jetzt im Tab <b>Kassenbuch</b> (nur in der Schulung). Hast du dich mal vertippt, kannst du dort die Buchung mit <b>„Stornieren“</b> rückgängig machen.<br><br>Als Nächstes: Lektion 3 (Online-Ticket) oder 4 (Gruppe)." }
    ]
  },
  online: {
    titel: "Online-Ticket (pretix)",
    schritte: [
      { text: () => "Manche Kunden haben ihr Ticket schon <b>im Internet bei pretix bezahlt</b>. Am Schalter bekommen sie nur noch die gedruckte Fahrkarte. Deshalb gilt: <b>Es wird kein Geld kassiert</b> – aber die Fahrgäste und die Fahrkarte müssen trotzdem gebucht werden." },
      { tab: "online", ziel: () => tutQ('#resListeOnline [data-res="demo-o1"]'), check: () => gewaehlteRes && gewaehlteRes.id === "demo-o1",
        text: () => "Ein Kunde zeigt dir seine Bestellung <b>#A1B2C</b>. Im Tab „Online“ stehen oben die angemeldeten Online-Bestellungen. Tippe bei <b>pretix #A1B2C</b> auf <b>„Auswählen“</b>." },
      { tab: "online", ziel: () => tutQ("#onlineList"),
        text: () => `Die gebuchten Tickets wurden <b>automatisch eingetragen</b>: ${escapeHtml(ticketsText(gewaehlteRes && gewaehlteRes.tickets) || "–")}.<br><br>Vergleiche das mit dem Ticket oder der Bestätigung des Kunden. Stimmt etwas nicht, kannst du die Zahlen mit + und − ändern.` },
      { ziel: () => tutQ("#zuZahlen"),
        text: () => "Beachte: <b>Zu zahlen: 0,00 €</b>. Der Kunde hat ja schon online bezahlt. Du musst kein Geld nehmen und kein Rückgeld geben." },
      { ziel: () => rgVerbuchen, check: () => verkaufZaehler > tut.startZaehler,
        text: () => "Gib die Fahrkarten aus dem Kartenblock aus (die <b>laufende Nummer</b> kommt später im Verkaufsbericht in den Ticketbestand). Dann tippe auf <b>„Kauf abschließen“</b>." },
      { text: () => "<b>Geschafft! 🎉</b> Die Bestellung ist als <b>angekommen</b> abgehakt, die Plätze zählen jetzt als besetzt. Im Verkaufsbericht wird der Wert der Online-Tickets automatisch vom erwarteten Bargeld abgezogen, damit die Kasse stimmt." }
    ]
  },
  karte: {
    titel: "Kartenzahlung und Gutschein", brauchtKarte: true,
    schritte: [
      { text: () => "Nicht jeder zahlt bar. Hier übst du <b>Kartenzahlung</b> und das <b>Einlösen eines Gutscheins</b>. (An echten Kassen gibt es die Wahl zwischen Bar und Karte nur in der Rolle „Verkauf &amp; Karte“.)" },
      { tab: "fahrkarten", ziel: tutPlusBtn("ra"), check: () => (saleQty.ra || 0) === 1,
        text: () => `Ein Kunde möchte <b>1× „${tutTicket("ra")}“</b> und zahlt mit <b>Karte</b>. Tippe 1× auf das <b>+</b>.` },
      { vor: () => setZahlweise("bar"), ziel: () => tutQ('#zahlweiseGroup [data-zahlweise="karte"]'), check: () => zahlweise === "karte",
        text: () => "Wähle unter „Zahlweise“ <b>Karte</b>. Dann braucht die App keinen „Gegeben“-Betrag, weil das Kartenlesegerät den Betrag abbucht." },
      { ziel: () => rgVerbuchen, check: () => verkaufZaehler > tut.startZaehler,
        text: () => `Gib den Betrag <b>${euro(zuZahlenCents())}</b> am Kartenlesegerät ein. Wenn die Zahlung geklappt hat, tippe auf <b>„Kauf abschließen“</b>. Die App bucht eine <b>Kartenzahlung</b> – sie erscheint nicht als Bargeld im Kassenbestand.` },
      { tab: "fahrkarten", vor: () => setZahlweise("bar"), ziel: tutPlusBtn("ra"), check: () => (saleQty.ra || 0) === 1,
        text: () => `Jetzt ein Gutschein: Eine Kundin hat einen <b>Einzelperson-Gutschein</b> und möchte damit <b>1× „${tutTicket("ra")}“</b> bezahlen. Wähle das Ticket mit <b>+</b>.` },
      { tab: "gutscheine", ziel: () => tutQ('#gutscheinList .sale-qty[data-key="einzelperson"]')?.closest(".sale-row"), check: () => (gutscheinQty.einzelperson || 0) === 1,
        text: () => "Wechsle in den Tab „Gutscheine“ und tippe bei <b>Einzelperson-Gutschein</b> auf <b>+</b>. Die Kundin gibt dir den Gutschein – nimm ihn an dich." },
      { ziel: () => tutQ("#zuZahlen"),
        text: () => "Schau auf <b>„Zu zahlen“</b>: Der Gutscheinwert wurde abgezogen, es sind <b>0,00 €</b> offen. Die Kundin muss nichts mehr bezahlen." },
      { ziel: () => rgVerbuchen, check: () => verkaufZaehler > tut.startZaehler + 1,
        text: () => "Tippe auf <b>„Kauf abschließen“</b>. Der Gutschein wird im Verkaufsbericht mitgezählt." },
      { text: () => "<b>Geschafft! 🎉</b> Karte und Gutschein sind im Verkaufsbericht eigene Zeilen, sie werden vom erwarteten Bargeld abgezogen. So stimmt die Kasse am Abend." }
    ]
  },
  storno: {
    titel: "Buchung stornieren",
    schritte: [
      { text: () => "Jedem passiert mal ein Fehler. Eine Buchung kannst du <b>stornieren</b> – sie bleibt dann durchgestrichen als Beleg sichtbar, zählt aber in keiner Summe mehr. Dabei werden auch die gezählten Fahrgäste wieder abgezogen. <b>Normale Nutzer können nur eigene Buchungen stornieren.</b>" },
      { tab: "fahrkarten", ziel: tutPlusBtn("ra"), check: () => verkaufZaehler > tut.startZaehler,
        text: () => "Zuerst brauchen wir etwas zum Stornieren. Verkaufe <b>1× „" + tutTicket("ra") + "“</b>: Ticket mit + wählen, unter „Gegeben“ „passend“ antippen, <b>„Kauf abschließen“</b>." },
      { ziel: tutTabBtn("kassenbuch"), check: tutTabAktiv("kassenbuch"),
        text: () => "Ups, der Kunde wollte eigentlich nicht fahren! Wechsle in den Tab <b>„Kassenbuch“</b>." },
      { ziel: () => tutQ("#kbList .activity-storno-btn"), check: () => !el("stornoOverlay").classList.contains("hidden"),
        text: () => "Unten in der Liste <b>„Buchungen“</b> steht dein Verkauf. Tippe rechts daneben auf <b>„Stornieren“</b>." },
      { ziel: () => el("stornoBestaetigen"), check: () => stornoZaehler > tut.startStorno,
        text: () => "Die App fragt zur Sicherheit nach. Lies die Meldung und bestätige mit <b>„Stornieren“</b>." },
      { text: () => "<b>Geschafft! 🎉</b> Die Buchung steht jetzt durchgestrichen in der Liste. Verkauf, Fahrgastzählung und Kassenbestand wurden zurückgesetzt. Nach Mitternacht (Tagesabschluss) ist kein Storno mehr möglich – korrigiere Fehler also am selben Tag." }
    ]
  },
  tagesende: {
    titel: "Tagesende und Abrechnung",
    schritte: [
      { text: () => "Am Ende des Tages machst du die <b>Abrechnung</b>: 1. Bargeld in der Kasse zählen, 2. Nummern der Fahrkarten eintragen, 3. prüfen, ob alles zusammenpasst. So fällt ein Fehlbetrag sofort auf." },
      { ziel: tutTabBtn("kassenbuch"), check: tutTabAktiv("kassenbuch"),
        text: () => "Wechsle in den Tab <b>„Kassenbuch“</b>." },
      { ziel: () => tutQ("#endbestandStueckelungGrid"), check: () => tutCents(el("endbestandGezaehltSumme").textContent) > 0,
        text: () => "Im Block <b>„Kassenbestand nach Dienstende (gezählt)“</b> trägst du ein, wie viele <b>Scheine und Münzen</b> tatsächlich in der Kasse liegen. Probiere es aus: Trage bei einigen Werten eine Anzahl ein, zum Beispiel 3 bei 10 €." },
      { ziel: () => tutQ("#endbestandDiffRow"),
        text: () => "Die App rechnet <b>Soll</b> (Anfangsbestand + Einnahmen − Auszahlungen) gegen <b>gezählt</b>. Die <b>Differenz sollte 0 sein</b>. Minus = es fehlt Geld, Plus = es ist mehr da. Hier in der Übung weicht sie natürlich ab." },
      { ziel: () => endbestandSpeichern, check: () => endbestandKlicks > tut.startEndbestand,
        text: () => "Tippe auf <b>„Gezählten Endbestand speichern“</b>. Dieser Betrag wird am nächsten Fahrtag automatisch als <b>Anfangsbestand</b> vorgeschlagen." },
      { ziel: tutTabBtn("bericht"), check: tutTabAktiv("bericht"),
        text: () => "Jetzt der <b>Verkaufsbericht</b>. Wechsle in den Tab „Verkaufsbericht“." },
      { ziel: () => tutQ("#berichtBody"), check: () => ticketBestand.ra && ticketBestand.ra.ende != null,
        text: () => "Der <b>Anfang</b> steht schon da (vom Dienstbeginn). Schau jetzt auf den Fahrkartenblock: Die Nummer des <b>obersten, noch nicht verkauften</b> Tickets ist das <b>Ende</b>. Trage sie in der Zeile „" + tutTicket("ra") + "“ bei <b>„Ende“</b> ein, zum Beispiel <b>105</b>. Verkauft = Ende − Anfang." },
      { ziel: () => tutQ("#berichtDiffRow"),
        text: () => "Weiter unten vergleicht die App das Bargeld laut Fahrkartennummern mit dem, was an den Kassen tatsächlich <b>bar gebucht</b> wurde. Die <b>Differenz muss 0 sein</b> – sonst stimmt eine Nummer nicht, oder ein Verkauf fehlt." },
      { text: () => "<b>Geschafft! 🎉</b> Mit „Bericht speichern“ sichert man den Bericht, im echten Betrieb auch „An Google Sheets senden“. Nach Mitternacht wird der Tag automatisch festgeschrieben und lässt sich nicht mehr ändern." }
    ]
  },
  familie: {
    titel: "Familienkarte",
    schritte: [
      { text: () => "Die <b>Familienkarte</b> gilt für <b>2 Erwachsene und 1 bis 3 Kinder</b>. Sie ist günstiger als einzelne Tickets. Wichtig ist, dass du die <b>Zahl der Kinder</b> angibst – danach richtet sich, wie viele Fahrgäste und Sitzplätze gezählt werden." },
      { tab: "fahrkarten", ziel: tutPlusBtn("rf"), check: () => (saleQty.rf || 0) === 1,
        text: () => `Eine Familie mit <b>2 Erwachsenen und 3 Kindern</b> möchte eine Hin- und Rückfahrt. Tippe <b>1× auf das +</b> bei „${tutTicket("rf")}“.${(saleQty.rf || 0) > 1 ? "<br><b>Nur eine Karte – korrigiere mit dem −.</b>" : ""}` },
      { tab: "fahrkarten", ziel: () => tutQ('#saleList .fam-btn[data-kinder="3"]'), check: () => (saleQty.rf || 0) === 1 && famKinderFuer("s", "rf", 1) === 3,
        text: () => "Unter der Karte sind zwei Knöpfe aufgetaucht: <b>„2 Kinder“</b> und <b>„3 Kinder“</b>. Voreingestellt sind 2 Kinder – das ist der Normalfall, und <b>ein einzelnes Kind zählt auch wie 2</b>. Diese Familie hat aber <b>3 Kinder</b>: Tippe auf <b>„3 Kinder“</b>." },
      { ziel: () => tutQ("#saleList .fam-kinder"),
        text: () => `Die App zählt jetzt <b>5 Personen</b> (2 Erwachsene + 3 Kinder) für die Fahrgastzählung und die Sitzplätze. Der Preis bleibt der Preis einer Familienkarte: <b>${euro(zuZahlenCents())}</b>.` },
      { ziel: () => tutQ(".chip-passend"), check: () => zuZahlenCents() > 0 && rgGegebenCents >= zuZahlenCents(),
        text: () => "Die Familie zahlt <b>passend bar</b>. Tippe unter „Gegeben“ auf <b>„passend“</b>." },
      { ziel: () => rgVerbuchen, check: () => verkaufZaehler > tut.startZaehler,
        text: () => "Tippe auf <b>„Kauf abschließen“</b>." },
      { text: () => "<b>Geschafft! 🎉</b> Es wurden 5 Fahrgäste gezählt. Bei 2 Kindern (oder nur 1 Kind) lässt du einfach „2 Kinder“ stehen, dann zählen 4 Personen." }
    ]
  },
  gruppe: {
    titel: "Gruppe mit Reservierung",
    schritte: [
      { text: () => "Gruppen melden sich vorher an. Die Anmeldung steht in der Fahrgastzählapp. Am Schalter wählst du die Gruppe aus, <b>zählst die tatsächliche Anzahl</b> und kassierst einen <b>freien Preis pro Person</b>." },
      { tab: "gruppen", ziel: () => tutQ('#resListe [data-res="demo-g1"]'), check: () => gewaehlteRes && gewaehlteRes.id === "demo-g1",
        text: () => "Die <b>Schulklasse 4b</b> ist da. Tippe im Tab „Gruppen“ bei „Schulklasse 4b (Demo)“ auf <b>„Auswählen“</b>." },
      { tab: "gruppen", ziel: () => tutQ('#gruppenList .sale-qty[data-key="gk"]')?.closest(".sale-row"), check: () => (gruppenQty.gk || 0) === 20 && (gruppenQty.ge || 0) === 3,
        text: () => "Angemeldet waren 3 Erwachsene und 22 Kinder – <b>gekommen sind aber nur 20 Kinder</b>. Ändere bei „Gruppe Kind“ die Anzahl auf <b>20</b> (mit − oder direkt eintippen). Es gilt immer die tatsächliche Zahl." },
      { tab: "gruppen", ziel: () => tutQ("#gruppenList"), check: () => (gruppenPreis.ge || 0) > 0 && (gruppenPreis.gk || 0) > 0,
        text: () => "Gruppen haben keinen festen Preis aus der Preisliste. Trage bei <b>beiden Zeilen den Preis pro Person</b> ein, zum Beispiel <b>4,00</b>. Danach rechnet die App die Summe aus." },
      { ziel: () => tutQ(".chip-passend"), check: () => zuZahlenCents() > 0 && rgGegebenCents >= zuZahlenCents(),
        text: () => `Zu zahlen: <b>${euro(zuZahlenCents())}</b>. Die Lehrerin zahlt passend bar. Tippe unter „Gegeben“ auf <b>„passend“</b>.` },
      { ziel: () => rgVerbuchen, check: () => verkaufZaehler > tut.startZaehler,
        text: () => "Tippe auf <b>„Kauf abschließen“</b>. Dabei wird die Gruppe in der Fahrgastzählapp als <b>angekommen</b> abgehakt und mit der tatsächlichen Zahl gezählt." },
      { text: () => "<b>Geschafft! 🎉</b> Gruppenverkäufe stehen im Verkaufsbericht in einer eigenen Zeile, sie haben keine laufende Ticketnummer." }
    ]
  }
};

// Gemeinsamer Anfang aller Verkaufs-Lektionen – so beginnt auch der echte Dienst:
// 1. Wechselgeld zählen (Anfangsbestand), 2. Nummern der ersten Fahrkarten eintragen.
const TUT_DIENSTBEGINN = [
  { text: () => "So beginnt ein echter Dienst – <b>bevor</b> du den ersten Fahrgast bedienst:<br><b>1.</b> Das Wechselgeld in der Kasse <b>zählen</b> (Anfangsbestand)<br><b>2.</b> Die <b>Nummern der ersten Fahrkarten</b> eintragen (Ticketbestand)<br>Erst dann wird verkauft. Nur so lässt sich am Abend nachweisen, dass die Kasse stimmt." },
  { ziel: tutTabBtn("kassenbuch"), check: tutTabAktiv("kassenbuch"),
    text: () => "Wechsle in den Tab <b>„Kassenbuch“</b>." },
  { ziel: () => tutQ("#tab-kassenbuch .kb-anfangsbestand"), check: () => tutCents(el("kbAnfang").textContent) > 0, schon: () => tutCents(el("kbAnfang").textContent) > 0,
    text: () => "Zähle das <b>Wechselgeld</b> in der Kasse. Trage bei <b>„Anfangsbestand“</b> den Betrag ein, zum Beispiel <b>100,00</b> (oder tippe auf „Stückeln“ und trage Scheine und Münzen einzeln ein), und tippe auf <b>„Speichern“</b>." },
  { ziel: tutTabBtn("bericht"), check: tutTabAktiv("bericht"),
    text: () => "Als Nächstes die Fahrkarten: Wechsle in den Tab <b>„Verkaufsbericht“</b>." },
  { ziel: () => tutQ("#berichtBody"),
    check: () => ["ra", "rk", "rf"].every((k) => ticketBestand[k] && ticketBestand[k].anfang != null),
    schon: () => ["ra", "rk", "rf"].every((k) => ticketBestand[k] && ticketBestand[k].anfang != null),
    text: () => `Auf jedem Fahrkartenblock steht eine <b>laufende Nummer</b>. Trage in der Spalte <b>„Anfang“</b> die Nummer des <b>obersten Tickets</b> ein. Zum Üben: <b>100</b> bei „${tutTicket("ra")}“, „${tutTicket("rk")}“ und „${tutTicket("rf")}“. Bestätige jede Eingabe mit Enter oder tippe daneben.` },
  { ziel: tutTabBtn("verkauf"), check: tutTabAktiv("verkauf"),
    text: () => "Jetzt ist die Kasse bereit. Wechsle zurück in den Tab <b>„Verkauf“</b>." }
];
// Eigene Lektion 1: Dienstbeginn (ohne "schon erledigt"-Überspringen, damit man alles durchläuft)
TUT_LEKTIONEN.start = {
  titel: "Dienstbeginn",
  schritte: TUT_DIENSTBEGINN.map((st) => { const k = { ...st }; delete k.schon; return k; }).concat([
    { text: () => "<b>Geschafft! 🎉</b> Anfangsbestand und Fahrkartennummern sind eingetragen – genau so beginnst du jeden echten Dienst. Jetzt kann verkauft werden. Weiter mit <b>Lektion 2 (Barverkauf)</b>." }
  ])
};

function tutStarten(id) {
  if (!istSchulung() || !TUT_LEKTIONEN[id]) return;
  document.querySelector('#tabbar .tab-btn[data-tab="verkauf"]')?.click();
  rgReset.click();               // leerer Warenkorb
  subscribeReservierungen();     // Demo-Reservierungen wiederherstellen
  setZahlweise("bar");
  if (TUT_LEKTIONEN[id].brauchtKarte && session.rolle !== "beide") { session.rolle = "beide"; applyRolleZuUI(); document.querySelector('#tabbar .tab-btn[data-tab="verkauf"]')?.click(); }
  tut = { id, schritte: TUT_LEKTIONEN[id].schritte, i: 0, startZaehler: verkaufZaehler, startStorno: stornoZaehler, startEndbestand: endbestandKlicks, aktiv: -1 };
  tutStartEl.classList.add("hidden");
  tutBoxEl.classList.remove("hidden");
  clearInterval(tutTimer);
  tutTimer = setInterval(tutTick, 350);
  tutTick();
}

function tutBeenden() {
  clearInterval(tutTimer); tutTimer = null;
  tut = null;
  tutBoxEl.classList.add("hidden");
  document.querySelectorAll(".tut-ziel").forEach((n) => n.classList.remove("tut-ziel"));
  if (istSchulung()) tutStartEl.classList.remove("hidden");
}

function tutWeiter() {
  if (!tut) return;
  if (tut.i >= tut.schritte.length - 1) { tutBeenden(); return; }
  tut.i++;
  tutTick();
}

function tutTick() {
  if (!tut) return;
  const schritt = tut.schritte[tut.i];
  const neu = tut.aktiv !== tut.i;
  if (neu) {
    tut.aktiv = tut.i;
    tut.scroll = false;
    if (schritt.tab && vtab !== schritt.tab) setVtab(schritt.tab);
    if (schritt.vor) { try { schritt.vor(); } catch (e) { /* ignorieren */ } }
    if (schritt.schon) { // Schritt ist schon erledigt (z. B. Anfangsbestand bereits eingetragen) -> überspringen
      let erledigt = false;
      try { erledigt = !!schritt.schon(); } catch (e) { erledigt = false; }
      if (erledigt) { tutWeiter(); return; }
    }
  }
  // Automatisch weiter, sobald die Aktion erledigt ist
  if (schritt.check && !neu) {
    let ok = false;
    try { ok = !!schritt.check(); } catch (e) { ok = false; }
    if (ok) { tutWeiter(); return; }
  }
  const letzter = tut.i === tut.schritte.length - 1;
  const lektion = TUT_LEKTIONEN[tut.id];
  const proz = Math.round(((tut.i + 1) / tut.schritte.length) * 100);
  tutBoxEl.innerHTML = `<div class="tut-kopf"><span>🎓 ${lektion.titel} · Schritt ${tut.i + 1} von ${tut.schritte.length}</span>
      <button type="button" class="tut-x" data-tut-aktion="ende" aria-label="Tutorial beenden">✕</button></div>
    <div class="tut-text">${schritt.text()}</div>
    <div class="tut-bar"><span style="width:${proz}%"></span></div>
    <div class="tut-fuss">
      ${schritt.check ? '<button type="button" class="btn btn-ghost btn-small" data-tut-aktion="weiter">Schritt überspringen</button>'
        : `<button type="button" class="btn btn-brass btn-small" data-tut-aktion="weiter">${letzter ? "Fertig" : "Weiter"}</button>`}
    </div>`;
  // Ziel hervorheben
  document.querySelectorAll(".tut-ziel").forEach((n) => n.classList.remove("tut-ziel"));
  let ziel = null;
  try { ziel = schritt.ziel ? schritt.ziel() : null; } catch (e) { ziel = null; }
  if (ziel) {
    ziel.classList.add("tut-ziel");
    if (!tut.scroll) { tut.scroll = true; ziel.scrollIntoView({ behavior: "smooth", block: "center" }); }
  }
}

tutBoxEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-tut-aktion]");
  if (!b) return;
  if (b.dataset.tutAktion === "ende") tutBeenden(); else tutWeiter();
});
tutStartEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-tut]");
  if (b) tutStarten(b.dataset.tut);
});


// ===========================================================
// SCHULUNG ZURÜCKSETZEN: neuer, leerer Übungsbereich (echte Daten bleiben unberührt)
// ===========================================================
function schulungZuruecksetzen() {
  if (!istSchulung()) return;
  // Eigener Dialog statt confirm(): Browser/Apps können confirm() stillschweigend blockieren
  const overlay = el("schulungOverlay");
  overlay.classList.remove("hidden");
  const schliessen = () => {
    overlay.classList.add("hidden");
    el("schulungResetOk").onclick = null;
    el("schulungResetAbbrechen").onclick = null;
  };
  el("schulungResetAbbrechen").onclick = schliessen;
  el("schulungResetOk").onclick = () => {
    schliessen();
    try {
      tutBeenden();
      const neu = neueSchulungId();
      leaveApp();                       // alle Abos beenden
      session.standort = neu;
      try { localStorage.setItem(LS_KEY, JSON.stringify(session)); } catch (e) { /* ignorieren */ }
      // Alle Übungsdaten im Speicher leeren, bevor neu verbunden wird
      buchungenListe = []; verkaeufeSums = {}; ticketBestand = {}; gutscheineSums = { familie: 0, einzelperson: 0 };
      onlineSumCents = 0; kassenbuchAnfangCents = 0; anfangsbestandCounts = {}; endbestandCounts = {};
      rgReset.click();
      enterApp();                       // neu verbinden mit dem leeren Übungsbereich
      showToast("Schulung zurückgesetzt – neuer Übungsbereich " + neu.slice(8) + ".");
    } catch (err) {
      console.error(err);
      showToast("Zurücksetzen fehlgeschlagen: " + err.message);
    }
  };
}
el("schulungResetBtn").addEventListener("click", schulungZuruecksetzen);

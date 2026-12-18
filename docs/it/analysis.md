# Analisi AI & Coaching Multi-Agente

Il modulo **Analisi AI** introduce un sistema avanzato di intelligenza artificiale dialettica e multi-agente ispirato alla metodologia di ricerca istituzionale di [TradingAgents](https://github.com/TauricResearch/TradingAgents).

Il sistema non esegue ordini a mercato, ma agisce come **consulente terzo imparziale e coach personale**, valutando ogni asset da più angolazioni contrapposte per eliminare bias emotivi, conferme premature o timori ingiustificati.

---

## 🏛️ L'Architettura del Dibattito Multi-Agente

Quando avvii un'analisi, diversi agenti specializzati collaborano e dibattono in parallelo:

```
                  ┌──────────────────────┐
                  │ Dati di Mercato Spot │
                  │ OHLCV, Multipli, DB  │
                  └──────────┬───────────┘
                             │
       ┌─────────────────────┼─────────────────────┐
       ▼                     ▼                     ▼
┌──────────────┐      ┌──────────────┐      ┌──────────────┐
│  Technical   │      │ Fundamental  │      │   Cyclical   │
│   Analyst    │      │ & Bond Analyst│     │   Analyst    │
│ (RSI, Trend) │      │ (PEG, Multipli)     │(Hurst, FFT)  │
└──────┬───────┘      └──────┬───────┘      └──────┬───────┘
       └─────────────────────┼─────────────────────┘
                             ▼
              ┌─────────────────────────────┐
              │  Dibattito Adversariale:    │
              │  Bull vs Bear Researcher    │
              └──────────────┬──────────────┘
                             ▼
              ┌─────────────────────────────┐
              │      Lead Researcher        │
              │  (Sintesi Istituzionale)    │
              └──────────────┬──────────────┘
                             ▼
              ┌─────────────────────────────┐
              │    Personal Trading Coach   │
              │  Score (1-10), Azioni, Bias │
              └─────────────────────────────┘
```

1. **Analisti di Primo Livello**:
   - **Technical Analyst**: calcola medie mobili (20, 50, 200), RSI, MACD, Bande di Bollinger, ATR, supporti e resistenze chiave.
   - **Fundamental / Bond Analyst**: analizza multipli azionari (P/E, Forward P/E, PEG ratio), margini, Free Cash Flow, consensus e target degli analisti di Wall Street; per i bond valuta rendimento a scadenza, cedole e durata residua.
   - **Cyclical Analyst**: calcola il **Hurst Exponent ($H$)** per determinare se il mercato è in trend persistente ($H > 0.55$) o mean-reverting ($H < 0.45$), e scompone i cicli temporali con FFT.
2. **Dibattito Adversariale (Bull vs Bear)**:
   - Il **Bull Researcher** evidenzia i catalizzatori di crescita e le ragioni per mantenere o incrementare.
   - Il **Bear Researcher** agisce da "avvocato del diavolo", scovando rischi nascosti, ipercomprato o debolezza di fondo.
3. **Sintesi della Commissione (Lead Researcher)**:
   - Pesa i due punti di vista formulando una raccomandazione ponderata.
4. **Personal Trading Coach**:
   - Assegna un punteggio sintetico da **1 a 10** e genera suggerimenti operativi concreti (revisione Stop Loss, trailing stop, take profit) e alert su bias emotivi (FOMO, overconfidence, panic selling).

---

## 🔍 Come Utilizzare l'Analisi AI

La schermata **Analisi AI** è organizzata in tre schede principali con accesso prioritario ai report già generati:

### 1. 📜 Archivio Analisi (Vista Predefinita)
- Accedi istantaneamente a tutti i report di analisi e coaching generati in precedenza.
- **Metriche KPI Superiori**: conteggio totale report, punteggio medio di disciplina e indicatore di freschezza (analisi recenti entro 30 giorni vs analisi da riaggiornare).
- **Filtri e Ricerca**: filtra per ticker, esito e data.
- **Gestione e Pulizia**: elimina report obsoleti o singoli test con il comando di archiviazione / purge.

### 2. 📁 Asset in Portafoglio / Trade
- Seleziona dal menu qualsiasi asset già presente nel tuo giornale:
  - ⚡ **Posizioni Azionarie Aperte (Trades)**: l'AI analizza la tua posizione specifica (prezzo medio di carico, PnL non realizzato, livelli di Stop Loss e Take Profit impostati). Inoltre, l'ultimo coaching completato per un trade è consultabile direttamente nella scheda del trade (tab **🤖 Coaching AI**).
  - 📊 **Holdings di Portafoglio**: per monitorare ETF e Obbligazioni in portafoglio.
  - 💡 **Trade Ideas & Scouting**: per verificare la validità di un setup prima di entrare.

### 3. 🔍 Ticker Personalizzato
- Inserisci qualsiasi ticker o denominazione aziendale (es. `NVDA`, `PLTR`, `Ferrari`, `ENI`).
- Il campo ricerca offre l'**autocomplete in tempo reale** collegato al database interno di borsa.
- Seleziona il mercato principale (`NASDAQ`, `NYSE`, `Euronext Milan`, `XETRA`, ecc.) e premi **🚀 Avvia Analisi Azionaria**.

---

## ⚡ Trasforma in Azione (Scouting o Nota)

Dall'intestazione del report generato, puoi convertire immediatamente le conclusioni dell'AI con il pulsante **`⚡ Trasforma in Azione`**:
1. **Idea di Scouting**: salva il titolo nella tua Watchlist con il prezzo trigger, lo Stop Loss (supporto tecnico) e il Target Price (consensus Wall Street) pre-compilati dall'AI.
2. **Nota di Trading**: registra le riflessioni nel diario giornaliero; include un editor **WYSIWYG** per rifinire il testo prima del salvataggio.

---

## ⚙️ Configurazione Provider LLM & Credenziali

Non è necessario modificare file di sistema o riavviare Docker per abilitare l'AI. Puoi configurare il tuo modello preferito direttamente dall'interfaccia:

1. Vai in **Impostazioni (`/settings`) -> Motore AI & Coaching (LLM)**.
2. Scegli il tuo provider preferito tra le card interattive:
   - **Google Gemini**: console [Google AI Studio](https://aistudio.google.com/app/apikey).
   - **OpenAI**: console [OpenAI Platform](https://platform.openai.com/api-keys).
   - **Anthropic Claude**: console [Anthropic Console](https://console.anthropic.com/).
   - **OpenRouter**: gateway unificato [OpenRouter.ai](https://openrouter.ai/keys) per accedere a centinaia di modelli (DeepSeek, Llama, Claude, GPT, Gemini).
   - **OpenCode Zen**: gateway unificato OpenAI-compatible [OpenCode Zen](https://opencode.ai/zen) (`https://opencode.ai/inference/openai/v1`) per accedere a modelli frontier e open curati con una singola API key (i modelli a pagamento / Go sono supportati dai client esterni).
   - **Ollama (Locale / Self-Hosted)**: 100% privato e gratuito sul tuo computer (endpoint predefinito `http://localhost:11434/v1` o `http://host.docker.internal:11434/v1` in Docker).
   - **Simulazione (Mock)**: modalità dimostrativa offline senza API key né costi.
3. Inserisci l'identificativo esatto del modello desiderato (es. consultando la documentazione del tuo provider) e la tua API Key (con tasto di visibilità 👁️).
4. Clicca su **🔌 Testa Connessione** per validare in tempo reale le credenziali e verificare la latenza di rete (ms).
5. Clicca su **💾 Salva configurazione AI**: le credenziali vengono memorizzate nelle preferenze utente nel tuo database protetto.

> **Nota per amministratori di sistema**: Se desideri impostare credenziali predefinite per l'intera istanza, consulta il file `.env.example` alle voci `ANALYSIS_LLM_PROVIDER`, `ANALYSIS_LLM_MODEL`, `ANALYSIS_API_KEY` e `ANALYSIS_BASE_URL`. Le preferenze personali dell'utente hanno sempre la precedenza sul file `.env`.


---

## Regime Quantitativo & Volatilità Avanzata (GARCH, ADF, HMM)

Oltre all'esponente di Hurst e alla decomposizione spettrale FFT, la pipeline di Analisi AI calcola in un unico passaggio (`compute_market_regime_intelligence`) quattro indicatori quantitativi probabilistici visibili nella testata del report e nella tab **Analisi Ciclica**:

```mermaid
flowchart LR
    OHLCV["Storico OHLCV (2 anni)"] --> SEAM["compute_market_regime_intelligence"]
    SEAM --> CYC["Hurst + FFT + Onda Armonica"]
    SEAM --> HMM["Gaussian HMM (2 Stati)<br/>Regime + Probabilità"]
    SEAM --> GARCH["GARCH(1,1)<br/>Volatilità attesa 1g / 5g"]
    SEAM --> ADF["Test ADF & Half-Life<br/>Stazionarietà + Mean Reversion"]
    CYC --> AGENTS["Agenti Technical · Cyclical · Bear"]
    HMM --> AGENTS
    GARCH --> AGENTS
    ADF --> AGENTS
```

1. **Regime HMM (2 Stati — Hidden Markov Model Gaussiano)**: classifica in modo causale (senza look-ahead) lo stato latente corrente dei rendimenti tra **Rialzista / Crescita** e **Ribassista / Difensivo**, mostrando la probabilità corrente e la durata attesa in barre.
2. **Volatilità GARCH(1,1)**: stima via Maximum Likelihood la volatilità annualizzata attesa a **1 giorno** e **5 giorni**, confrontandola con la volatilità di lungo periodo per individuare fasi di *volatility clustering* o compressione.
3. **Stazionarietà ADF & Half-Life**: il test *Augmented Dickey-Fuller* verifica se la serie dei log-prezzi mostra stazionarietà statistica, mentre l'*Half-Life* misura in quante barre un'oscillazione tende a dimezzare la propria deviazione dalla media.

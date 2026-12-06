import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  clearConnectionCredentials,
  GasClientError,
  pingBackend,
  saveConnectionSettings
} from '../api/gasClient';
import type { ConnectionSettings, PingResponse } from '../types/models';

interface SettingsViewProps {
  settings: ConnectionSettings;
  onSettingsChange: (next: ConnectionSettings) => void;
}

export function SettingsView({ settings, onSettingsChange }: SettingsViewProps) {
  const [gasUrlInput, setGasUrlInput] = useState(settings.gasUrl);
  const [passcodeInput, setPasscodeInput] = useState(settings.passcode);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [isPinging, setIsPinging] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pingResult, setPingResult] = useState<PingResponse | null>(null);
  const [pingDurationSec, setPingDurationSec] = useState<number | null>(null);
  const [pingError, setPingError] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setGasUrlInput(settings.gasUrl);
    setPasscodeInput(settings.passcode);
  }, [settings.gasUrl, settings.passcode]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
    };
  }, []);

  function startElapsedTimer(): number {
    const startedAt = performance.now();
    setElapsedSec(0);
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
    }
    timerRef.current = window.setInterval(() => {
      const sec = (performance.now() - startedAt) / 1000;
      setElapsedSec(sec);
    }, 100);
    return startedAt;
  }

  function stopElapsedTimer(startedAt: number): number {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return (performance.now() - startedAt) / 1000;
  }

  function handleSaveForm(e: FormEvent) {
    e.preventDefault();
    const saved = saveConnectionSettings({
      gasUrl: gasUrlInput,
      passcode: passcodeInput,
      demoMode: settings.demoMode
    });
    onSettingsChange(saved);
    setSaveNotice('接続設定をこのブラウザの localStorage に保存しました。');
    setPingError(null);
  }

  function handleToggleDemoMode() {
    const nextDemo = !settings.demoMode;
    const saved = saveConnectionSettings({
      gasUrl: gasUrlInput,
      passcode: passcodeInput,
      demoMode: nextDemo
    });
    onSettingsChange(saved);
    setPingResult(null);
    setPingError(null);
    setSaveNotice(
      nextDemo
        ? 'Demo モードを有効にしました（バックエンド未接続で動作確認できます）。'
        : 'Demo モードを解除しました。'
    );
  }

  function handleClearCredentials() {
    const cleared = clearConnectionCredentials(settings.demoMode);
    setGasUrlInput('');
    setPasscodeInput('');
    onSettingsChange(cleared);
    setPingResult(null);
    setPingError(null);
    setSaveNotice('保存済みの GAS URL とパスコードを消去しました。');
  }

  async function handleRunPing() {
    setSaveNotice(null);
    setPingError(null);

    const candidateSettings: ConnectionSettings = {
      gasUrl: gasUrlInput.trim(),
      passcode: passcodeInput,
      demoMode: settings.demoMode
    };

    // Save current inputs before pinging so settings stay in sync
    const persisted = saveConnectionSettings(candidateSettings);
    onSettingsChange(persisted);

    setIsPinging(true);
    const startedAt = startElapsedTimer();

    try {
      const result = await pingBackend(persisted);
      const duration = stopElapsedTimer(startedAt);
      setPingDurationSec(duration);
      setPingResult(result);
    } catch (err) {
      stopElapsedTimer(startedAt);
      setPingResult(null);
      if (err instanceof GasClientError) {
        setPingError(err.message);
      } else {
        setPingError(
          err instanceof Error ? err.message : '接続テスト中に予期しないエラーが発生しました。'
        );
      }
    } finally {
      setIsPinging(false);
    }
  }

  return (
    <section aria-labelledby="heading-settings">
      <header className="page-header">
        <div className="page-header__eyebrow">
          <span className="accent-dot" aria-hidden="true" />
          <span>CONNECTION &amp; ENVIRONMENT</span>
        </div>
        <h1 id="heading-settings" className="page-header__title">
          設定
        </h1>
        <p className="page-header__lead">
          Google Apps Script Web API の接続情報と Demo モードを管理します。入力した URL とパスコードはこの端末のブラウザ（localStorage）にのみ保存されます。
        </p>
      </header>

      <article className="editorial-card">
        <div className="editorial-card__header">
          <h2 className="editorial-card__title">Demo モード</h2>
          <span className="editorial-card__meta">
            {settings.demoMode ? 'ACTIVE' : 'OFF'}
          </span>
        </div>

        <div className="toggle-row">
          <div>
            <div className="field-label">バックエンド未接続でプレビューする</div>
            <p className="field-hint">
              ON にすると GAS へ通信せず、モックデータで接続テストや各画面の動作を確認できます。
            </p>
          </div>
          <div className="toggle-tap-wrapper">
            <button
              id="toggle-demo-mode"
              type="button"
              role="switch"
              aria-checked={settings.demoMode}
              aria-label="Demo モードを切り替える"
              className="toggle-switch"
              onClick={handleToggleDemoMode}
            />
          </div>
        </div>
      </article>

      <article className="editorial-card">
        <div className="editorial-card__header">
          <h2 className="editorial-card__title">GAS Web API 接続設定</h2>
          <span className="editorial-card__meta">localStorage only</span>
        </div>

        <form className="form-stack" onSubmit={handleSaveForm}>
          <div className="field-group">
            <label htmlFor="input-gas-url" className="field-label">
              GAS Web App URL (`/exec`)
            </label>
            <input
              id="input-gas-url"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              className="text-input text-input--mono"
              placeholder="https://script.google.com/macros/s/.../exec"
              value={gasUrlInput}
              onChange={(e) => setGasUrlInput(e.target.value)}
            />
            <span className="field-hint">
              GAS の「新しいデプロイ（ウェブアプリ / アクセスできるユーザー: 全員）」で発行された `/exec` URL を指定します。
            </span>
          </div>

          <div className="field-group">
            <label htmlFor="input-api-passcode" className="field-label">
              API パスコード (`API_PASSCODE`)
            </label>
            <input
              id="input-api-passcode"
              type="password"
              autoComplete="current-password"
              className="text-input"
              placeholder="Script Properties の API_PASSCODE と同じ値"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
            />
            <span className="field-hint">
              リクエストは CORS プリフライトを回避する `text/plain; charset=utf-8` 形式で送信されます。
            </span>
          </div>

          <div className="button-row">
            <button
              id="btn-ping-connection"
              type="button"
              className="btn btn--primary"
              disabled={isPinging}
              onClick={handleRunPing}
            >
              <span>
                {isPinging
                  ? '接続テスト実行中...'
                  : settings.demoMode
                    ? '接続テスト (Demo Ping)'
                    : '接続テスト (Ping)'}
              </span>
              {isPinging && (
                <span className="elapsed-badge" aria-live="polite">
                  {elapsedSec.toFixed(1)}s
                </span>
              )}
            </button>

            <button
              id="btn-save-settings"
              type="submit"
              className="btn btn--secondary"
              disabled={isPinging}
            >
              設定を保存
            </button>

            <button
              id="btn-clear-settings"
              type="button"
              className="btn btn--ghost"
              disabled={isPinging || (!gasUrlInput && !passcodeInput)}
              onClick={handleClearCredentials}
            >
              認証情報を消去
            </button>
          </div>
        </form>

        {saveNotice && (
          <div className="inline-feedback" role="status">
            {saveNotice}
          </div>
        )}

        {pingError && (
          <div className="inline-feedback inline-feedback--error" role="alert">
            <strong>接続エラー:</strong> {pingError}
          </div>
        )}

        {pingResult && (
          <div className="ping-report" aria-live="polite">
            <div className="inline-feedback inline-feedback--ok">
              <strong>
                {pingResult.isDemoMock
                  ? 'Demo モード応答を確認しました'
                  : 'GAS バックエンドとの疎通に成功しました'}
              </strong>
              {pingDurationSec !== null && (
                <span className="elapsed-badge"> ({pingDurationSec.toFixed(2)}s)</span>
              )}
            </div>

            <div className="ping-report__heading" style={{ marginTop: '20px' }}>
              <span>4-Sheet Database Status</span>
              <span>Server: {pingResult.server_time}</span>
            </div>

            <div className="ping-grid">
              {(
                [
                  ['movies', pingResult.sheets.movies],
                  ['watchlist', pingResult.sheets.watchlist],
                  ['ai_dismissed', pingResult.sheets.ai_dismissed],
                  ['settings_cache', pingResult.sheets.settings_cache]
                ] as const
              ).map(([sheetName, status]) => (
                <div key={sheetName} className="ping-cell">
                  <div className="ping-cell__name">{sheetName}</div>
                  <div className="ping-cell__value">
                    {status.exists ? `${status.count} 件` : '未作成 (initSheets 要実行)'}
                  </div>
                </div>
              ))}
            </div>

            <div className="ping-report__heading" style={{ marginTop: '20px' }}>
              <span>Script Properties Status</span>
              <span>Zero-Secret Verified</span>
            </div>

            <ul className="spec-list">
              <li className="spec-list__item">
                <span className="spec-list__label">TMDB_API_KEY</span>
                <span className="spec-list__detail">
                  {pingResult.config.hasTmdbKey ? '設定済み' : '未設定 (Step 1 で使用)'}
                </span>
              </li>
              <li className="spec-list__item">
                <span className="spec-list__label">GEMINI_API_KEY</span>
                <span className="spec-list__detail">
                  {pingResult.config.hasGeminiKey ? '設定済み' : '未設定 (Step 2–4 で使用)'}
                </span>
              </li>
              <li className="spec-list__item">
                <span className="spec-list__label">GEMINI_FAST_MODEL</span>
                <span className="spec-list__detail">{pingResult.config.fastModel}</span>
              </li>
              <li className="spec-list__item">
                <span className="spec-list__label">GEMINI_DEEP_MODEL</span>
                <span className="spec-list__detail">{pingResult.config.deepModel}</span>
              </li>
              <li className="spec-list__item">
                <span className="spec-list__label">SVG_FOLDER_ID</span>
                <span className="spec-list__detail">
                  {pingResult.config.hasSvgFolder ? '設定済み' : '未設定 (Step 4 で使用)'}
                </span>
              </li>
            </ul>
          </div>
        )}
      </article>
    </section>
  );
}

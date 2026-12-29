import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { router } from '@inertiajs/react';

type MenuItem = { label: string; action?: () => void } | { separator: true };
type NativeDisplay = { id: number | string; label: string; width: number; height: number; primary: boolean; selected: boolean };

function xsrfHeaders(): HeadersInit {
    const m = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
    return {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(m ? { 'X-XSRF-TOKEN': decodeURIComponent(m[1]) } : {}),
    };
}

function getSnapshot() { return localStorage.getItem('lc-dark-mode') === 'true'; }
function getServerSnapshot() { return false; }
function subscribe(callback: () => void) {
    window.addEventListener('storage', callback);
    return () => window.removeEventListener('storage', callback);
}

export default function Topbar() {
    const [activeMenu, setActiveMenu] = useState<string | null>(null);
    const [importing, setImporting]   = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Desktop app only: list of monitors so Live can be sent to the projector.
    const [displays, setDisplays] = useState<NativeDisplay[] | null>(null);

    useEffect(() => {
        fetch('/native/displays', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
            .then(r => (r.ok ? r.json() : null))
            .then(d => { if (d?.native) setDisplays(d.displays); })
            .catch(() => {});
    }, []);

    // Is a Live window open? It sends a heartbeat every second over the live channel.
    const [liveOpen, setLiveOpen] = useState(false);

    useEffect(() => {
        const ch = new BroadcastChannel('lifecast-live');
        let timer: ReturnType<typeof setTimeout> | undefined;
        ch.addEventListener('message', (e: MessageEvent) => {
            if (e.data?.type === 'live-alive' || e.data?.type === 'request-state') {
                setLiveOpen(true);
                clearTimeout(timer);
                timer = setTimeout(() => setLiveOpen(false), 2500);
            } else if (e.data?.type === 'live-bye') {
                clearTimeout(timer);
                setLiveOpen(false);
            }
        });
        return () => { clearTimeout(timer); ch.close(); };
    }, []);

    const openLive = () => {
        if (displays) {
            fetch('/native/live/open', { method: 'POST', headers: xsrfHeaders(), credentials: 'same-origin' });
        } else {
            window.open('/live', 'lifecast-live-window');
        }
    };

    const closeLive = () => {
        if (displays) {
            fetch('/native/live/close', { method: 'POST', headers: xsrfHeaders(), credentials: 'same-origin' });
        } else {
            const ch = new BroadcastChannel('lifecast-live');
            ch.postMessage({ type: 'live-close' });
            ch.close();
        }
        setLiveOpen(false);
    };

    const selectDisplay = (id: number | string) => {
        setScreenMenu(false);
        fetch('/native/display', {
            method: 'POST', headers: xsrfHeaders(), credentials: 'same-origin', body: JSON.stringify({ id }),
        })
            .then(r => (r.ok ? r.json() : null))
            .then(d => {
                if (!d) return;
                setDisplays(d.displays);
                if (liveOpen) openLive(); // move the open Live window to the new monitor
            });
    };

    const [screenMenu, setScreenMenu] = useState(false);
    const screenRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!screenMenu) return;
        const off = (e: MouseEvent) => { if (!screenRef.current?.contains(e.target as Node)) setScreenMenu(false); };
        document.addEventListener('mousedown', off);
        return () => document.removeEventListener('mousedown', off);
    }, [screenMenu]);
    const target = displays?.find(d => d.selected) ?? null;

    const isDark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

    const toggleDark = () => {
        const next = !isDark;
        localStorage.setItem('lc-dark-mode', String(next));
        document.documentElement.classList.toggle('dark', next);
        window.dispatchEvent(new StorageEvent('storage', { key: 'lc-dark-mode' }));
    };

    useEffect(() => {
        const dark = localStorage.getItem('lc-dark-mode') === 'true';
        document.documentElement.classList.toggle('dark', dark);
    }, []);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setActiveMenu(null);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const closeMenu = () => setActiveMenu(null);
    const toggleMenu = (menu: string) => setActiveMenu(prev => (prev === menu ? null : menu));

    const handleExport = () => {
        closeMenu();
        window.location.href = '/console/export';
    };

    const handleImportClick = () => {
        closeMenu();
        fileInputRef.current?.click();
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setImporting(true);
        const form = new FormData();
        form.append('file', file);

        router.post('/console/import', form, {
            onFinish: () => {
                setImporting(false);
                if (e.target) e.target.value = '';
            },
        });
    };

    const menuConfigs: Record<string, MenuItem[]> = {
        schedule: [
            { label: 'Add to Schedule' },
            { label: 'View Schedule' },
            { label: 'Import Schedule' },
        ],
        display: [
            liveOpen
                ? { label: 'Close Live Output (Esc)', action: () => { closeMenu(); closeLive(); } }
                : { label: 'Show Live Output', action: () => { closeMenu(); openLive(); } },
            ...(displays && displays.length > 0 ? [
                { separator: true } as MenuItem,
                { label: 'Live output on:' },
                ...displays.map(d => ({
                    label: `${d.selected ? '✓ ' : '\u00A0\u00A0\u00A0'}${d.label} — ${d.width}×${d.height}${d.primary ? ' (main)' : ''}`,
                    action: () => selectDisplay(d.id),
                })),
                { separator: true } as MenuItem,
            ] : []),
            { label: 'Preview Screen' },
            { label: 'Output Settings' },
        ],
        settings: [
            { label: 'Preferences' },
            { label: 'Theme Settings' },
            { label: 'Keyboard Shortcuts' },
            { separator: true },
            { label: 'Export Data', action: handleExport },
            { label: 'Import Data', action: handleImportClick },
        ],
        help: [
            { label: 'Call iverson pogi' },
        ],
    };

    return (
        <header className="lc-topbar">
            <div className="lc-logo">
                <img src="/images/LCMI-White-logo-2048x650.png" alt="LCMI" />
                <span className="lc-logo-name">LifeCast</span>
            </div>

            <div className="lc-sep" />

            <nav className="lc-topbar-nav" ref={containerRef}>
                {(['schedule', 'display', 'settings', 'help'] as const).map(menuKey => (
                    <div key={menuKey} className="lc-menu-group">
                        <button
                            type="button"
                            className="lc-menu-trigger"
                            onClick={() => toggleMenu(menuKey)}
                            aria-expanded={activeMenu === menuKey}
                            aria-haspopup="true"
                        >
                            {menuKey.charAt(0).toUpperCase() + menuKey.slice(1)}
                        </button>

                        <div className={`lc-submenu-panel ${activeMenu === menuKey ? 'open' : ''}`}>
                            {menuConfigs[menuKey].map((item, i) =>
                                'separator' in item ? (
                                    <div key={i} className="lc-submenu-sep" />
                                ) : (
                                    <button
                                        key={item.label}
                                        type="button"
                                        onClick={() => { item.action?.(); closeMenu(); }}
                                    >
                                        {item.label}
                                    </button>
                                )
                            )}
                        </div>
                    </div>
                ))}
            </nav>

            <div className="lc-spacer" />

            <div className="lc-actions">
                {importing && <span className="lc-import-status">Importing…</span>}

                {displays && displays.length > 0 && (
                    <div className="lc-screen-pick" ref={screenRef}>
                        <button
                            type="button"
                            className={`lc-screen-btn${liveOpen ? ' is-live' : ''}`}
                            onClick={() => setScreenMenu(v => !v)}
                            title="Choose which monitor shows Live"
                        >
                            <i className="fa-solid fa-display"></i>
                            <span>
                                {liveOpen ? 'Live on ' : ''}{target?.label ?? 'No display'}
                                {!liveOpen && target && <em> · {target.width}×{target.height}</em>}
                            </span>
                            <i className="fa-solid fa-chevron-down lc-screen-caret"></i>
                        </button>
                        {screenMenu && (
                            <div className="lc-screen-menu">
                                <div className="lc-screen-menu-head">Show Live on</div>
                                {displays.map(d => (
                                    <button key={String(d.id)} type="button" className={d.selected ? 'selected' : ''} onClick={() => selectDisplay(d.id)}>
                                        <i className="fa-solid fa-display"></i>
                                        <span className="lc-screen-menu-name">{d.label}{d.primary && <small>This screen</small>}</span>
                                        <span className="lc-screen-menu-res">{d.width}×{d.height}</span>
                                        {d.selected && <i className="fa-solid fa-check lc-screen-check"></i>}
                                    </button>
                                ))}
                                {displays.length === 1 && <div className="lc-screen-menu-tip">Connect a projector or TV to see it here.</div>}
                            </div>
                        )}
                    </div>
                )}

                {liveOpen ? (
                    <button className="lc-btn-open-live is-open" onClick={closeLive} title="Close the Live window (Esc on the Live screen)">
                        <i className="fa-solid fa-xmark"></i>
                        Close Live
                    </button>
                ) : (
                    <button className="lc-btn-open-live" onClick={openLive}>
                        <span className="lc-live-dot" />
                        Open Live Window
                    </button>
                )}

                <label
                    className="lc-theme-toggle"
                    title="Toggle dark mode"
                    onClick={toggleDark}
                >
                    <div className="lc-toggle-track">
                        <div className="lc-toggle-thumb" suppressHydrationWarning>
                            {isDark ? '🌙' : '☀️'}
                        </div>
                    </div>
                </label>
            </div>

            <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                style={{ display: 'none' }}
                onChange={handleFileChange}
            />
        </header>
    );
}

import { useState, useEffect, useRef } from 'react';

const CHANNEL = 'lifecast-live';
const FADE_MS = 300;

interface TextStyle {
    font: string;
    fontSize: number;
    bold: boolean;
    italic: boolean;
    shadow: boolean;
    textAlign: 'left' | 'center' | 'right';
    textPos: 'top' | 'center' | 'bottom';
    lineSpacing: number;
    textColor: string;
    labelColor: string;
    transition: 'none' | 'fade' | 'zoom' | 'slide';
}

const DEFAULT_TEXT_STYLE: TextStyle = {
    font: 'Segoe UI',
    fontSize: 48,
    bold: true,
    italic: false,
    shadow: false,
    textAlign: 'center',
    textPos: 'center',
    lineSpacing: 1.7,
    textColor: '#ffffff',
    labelColor: '#8cc341',
    transition: 'fade',
};

function transitionStyle(visible: boolean, type: string): React.CSSProperties {
    if (type === 'none') return {};
    const opacity = visible ? 1 : 0;
    if (type === 'zoom') return {
        opacity,
        transform: visible ? 'scale(1)' : 'scale(0.96)',
        transition: 'opacity 300ms ease, transform 300ms ease',
    };
    if (type === 'slide') return {
        opacity,
        transform: visible ? 'translateY(0)' : 'translateY(-16px)',
        transition: 'opacity 300ms ease, transform 300ms ease',
    };
    return { opacity, transition: 'opacity 300ms ease' };
}

interface SlideContent {
    kind: 'slide';
    label: string | null;
    text: string;
    songTitle: string;
    theme: { css_bg: string; text_color: string } | null;
    blank: boolean;
    textStyle: TextStyle;
}

interface MediaContent {
    kind: 'media';
    mediaType?: 'image' | 'video';
    key?: number;
    loop?: boolean;
    url: string;
    title: string;
}

type VideoCmd = { cmd: 'play' | 'pause' | 'seek'; time?: number };

function applyVideoCmd(el: HTMLVideoElement, c: VideoCmd) {
    if (c.time !== undefined) el.currentTime = c.time;
    if (c.cmd === 'play') playWithSound(el);
    if (c.cmd === 'pause') el.pause();
}

// Desktop app allows sound autoplay; a plain browser may refuse until someone clicks,
// in which case play muted so the picture still runs.
function playWithSound(el: HTMLVideoElement) {
    el.play().catch(() => { el.muted = true; el.play().catch(() => {}); });
}

interface LiveState {
    content: SlideContent | MediaContent | null;
    outputRatio: string;
}

function useViewportRatio(outputRatio: string) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewportRef  = useRef<HTMLDivElement>(null);
    const [vpHeight, setVpHeight] = useState(1080);

    useEffect(() => {
        const container = containerRef.current;
        const viewport  = viewportRef.current;
        if (!container || !viewport) return;

        const update = () => {
            const [rw, rh] = outputRatio.split('/').map(Number);
            const ratio    = rw / rh;
            const cw = container.clientWidth;
            const ch = container.clientHeight;
            const vpW = cw / ch > ratio ? ch * ratio : cw;
            const vpH = cw / ch > ratio ? ch         : cw / ratio;
            viewport.style.width  = `${vpW}px`;
            viewport.style.height = `${vpH}px`;
            setVpHeight(vpH);
        };

        update();
        const ro = new ResizeObserver(update);
        ro.observe(container);
        return () => ro.disconnect();
    }, [outputRatio]);

    return { containerRef, viewportRef, vpHeight };
}

function LiveSlide({ content, outputRatio }: { content: SlideContent; outputRatio: string }) {
    const { containerRef, viewportRef, vpHeight } = useViewportRatio(outputRatio);
    const ts        = content.textStyle ?? DEFAULT_TEXT_STYLE;
    const fontScale = vpHeight > 0 ? vpHeight / 720 : 1;
    const isImageBg   = content.theme?.css_bg.startsWith('url(');
    const screenStyle = content.theme
        ? { background: content.theme.css_bg, ...(isImageBg ? { backgroundSize: 'cover', backgroundPosition: 'center' } : {}) }
        : { background: '#111' };
    const contentStyle = {
        ...screenStyle,
        justifyContent: ts.textPos === 'top' ? 'flex-start' : ts.textPos === 'bottom' ? 'flex-end' : 'center',
    };
    const lyricStyle: React.CSSProperties = {
        color:      ts.textColor ?? '#ffffff',
        fontFamily: ts.font,
        fontSize:   `${Math.round(ts.fontSize * fontScale)}px`,
        fontWeight: ts.bold ? 700 : 400,
        fontStyle:  ts.italic ? 'italic' : 'normal',
        textShadow: ts.shadow ? '0 2px 8px rgba(0,0,0,0.85)' : 'none',
        textAlign:  ts.textAlign,
        lineHeight: ts.lineSpacing,
    };

    return (
        <div ref={containerRef} className="lc-live-output" style={screenStyle}>
            <div className="lc-screen-ambient" />
            <div ref={viewportRef} className="lc-output-viewport">
                <div className="lc-slide-content" style={contentStyle}>
                    {!content.blank && content.label && (
                        <span className="lc-verse-label" style={{ color: ts.labelColor }}>{content.label}</span>
                    )}
                    {!content.blank && (
                        <div
                            className="lc-lyric-text"
                            style={lyricStyle}
                            dangerouslySetInnerHTML={{ __html: content.text.replace(/\n/g, '<br>') }}
                        />
                    )}
                    {!content.blank && (
                        <span className="lc-song-title" style={{ color: ts.labelColor }}>{content.songTitle}</span>
                    )}
                </div>
            </div>
        </div>
    );
}

function LiveVideo({ content, outputRatio, videoRef, onReady, onStatus }: {
    content: MediaContent;
    outputRatio: string;
    videoRef: React.RefObject<HTMLVideoElement | null>;
    onReady: (el: HTMLVideoElement) => void;
    onStatus: (el: HTMLVideoElement, key: number | undefined) => void;
}) {
    const { containerRef, viewportRef } = useViewportRatio(outputRatio);
    const report = (e: React.SyntheticEvent<HTMLVideoElement>) => onStatus(e.currentTarget, content.key);

    return (
        <div ref={containerRef} className="lc-live-output" style={{ background: '#000' }}>
            <div ref={viewportRef} className="lc-output-viewport">
                <video
                    ref={videoRef}
                    data-key={content.key}
                    src={content.url}
                    loop={!!content.loop}
                    playsInline
                    style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#000' }}
                    onLoadedMetadata={e => onReady(e.currentTarget)}
                    onTimeUpdate={report}
                    onPlay={report}
                    onPause={report}
                    onSeeked={report}
                    onEnded={report}
                />
            </div>
        </div>
    );
}

function LiveMedia({ content, outputRatio }: { content: MediaContent; outputRatio: string }) {
    const { containerRef, viewportRef } = useViewportRatio(outputRatio);

    return (
        <div ref={containerRef} className="lc-live-output" style={{ background: '#060606' }}>
            <img src={content.url} aria-hidden className="lc-media-ambient" />
            <div ref={viewportRef} className="lc-output-viewport">
                <img
                    src={content.url}
                    alt={content.title}
                    style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
            </div>
        </div>
    );
}

export default function Live() {
    const [displayState, setDisplayState] = useState<LiveState>({ content: null, outputRatio: '16/9' });
    const [visible, setVisible]           = useState(true);
    const pendingRef    = useRef<LiveState | null>(null);
    const timerRef      = useRef<ReturnType<typeof setTimeout> | null>(null);
    const transitionRef = useRef<string>('fade');
    const channelRef    = useRef<BroadcastChannel | null>(null);

    // ── Video ──
    const videoRef      = useRef<HTMLVideoElement | null>(null);
    const videoKeyRef   = useRef<number | null>(null);   // key of the video being shown (or about to be)
    const pendingCmdRef = useRef<VideoCmd | null>(null); // command that arrived before the video loaded
    const volumeRef     = useRef(0.8);

    const reportStatus = (el: HTMLVideoElement, key: number | null | undefined = videoKeyRef.current) => {
        if (key !== videoKeyRef.current) return; // an outgoing video still fading out
        channelRef.current?.postMessage({
            type: 'video-status',
            key,
            time: el.currentTime,
            duration: isFinite(el.duration) ? el.duration : 0,
            paused: el.paused,
            ended: el.ended,
        });
    };

    const onVideoReady = (el: HTMLVideoElement) => {
        el.volume = volumeRef.current;
        const c = pendingCmdRef.current;
        pendingCmdRef.current = null;
        if (c) applyVideoCmd(el, c); else playWithSound(el); // Send Live = play from the start
    };

    useEffect(() => {
        const channel = new BroadcastChannel(CHANNEL);
        channelRef.current = channel;

        channel.onmessage = (e: MessageEvent) => {
            if (e.data?.type === 'volume') {
                volumeRef.current = e.data.value;
                if (videoRef.current) videoRef.current.volume = e.data.value;
                return;
            }
            if (e.data?.type === 'video-cmd') {
                if (e.data.key !== videoKeyRef.current) return;
                const c: VideoCmd = { cmd: e.data.cmd, time: e.data.time };
                const el = videoRef.current;
                if (el && el.readyState >= 1) applyVideoCmd(el, c); else pendingCmdRef.current = c;
                return;
            }
            if (e.data?.type === 'state') {
                const next: LiveState = { content: e.data.content, outputRatio: e.data.outputRatio };
                const nextVideoKey = next.content?.kind === 'media' && next.content.mediaType === 'video' ? (next.content.key ?? null) : null;

                // Same video re-broadcast (e.g. a style change): update quietly, don't restart or fade
                if (nextVideoKey !== null && nextVideoKey === videoKeyRef.current) {
                    pendingRef.current = next;
                    setDisplayState(next);
                    return;
                }
                videoKeyRef.current = nextVideoKey;
                pendingCmdRef.current = null;
                const t = next.content?.kind === 'slide'
                    ? (next.content.textStyle?.transition ?? 'fade')
                    : 'fade';

                pendingRef.current = next;
                if (timerRef.current) clearTimeout(timerRef.current);

                if (t === 'none') {
                    transitionRef.current = t;
                    setDisplayState(next);
                    return;
                }

                transitionRef.current = t;
                setVisible(false);
                timerRef.current = setTimeout(() => {
                    setDisplayState(pendingRef.current!);
                    setVisible(true);
                }, FADE_MS);
            }
        };

        channel.postMessage({ type: 'request-state' });

        return () => {
            channel.close();
            channelRef.current = null;
            if (timerRef.current) clearTimeout(timerRef.current);
        };
    }, []);

    // Tell the console a Live window is open (drives its Open/Close Live button)
    useEffect(() => {
        const ch = new BroadcastChannel(CHANNEL);
        const alive = () => ch.postMessage({ type: 'live-alive' });
        const bye = () => ch.postMessage({ type: 'live-bye' });
        ch.onmessage = (e: MessageEvent) => { if (e.data?.type === 'live-close') window.close(); };
        alive();
        const id = setInterval(alive, 1000);
        window.addEventListener('pagehide', bye);
        return () => { clearInterval(id); window.removeEventListener('pagehide', bye); bye(); ch.close(); };
    }, []);

    // Heartbeat so the console keeps following even while paused
    useEffect(() => {
        const id = setInterval(() => { const el = videoRef.current; if (el) reportStatus(el, Number(el.dataset.key)); }, 500);
        return () => clearInterval(id);
    }, []);

    // Desktop app: Esc closes this frameless fullscreen window (the endpoint 404s harmlessly in a browser).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            const m = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
            fetch('/native/live/close', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { Accept: 'application/json', ...(m ? { 'X-XSRF-TOKEN': decodeURIComponent(m[1]) } : {}) },
            }).catch(() => {});
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const { content, outputRatio } = displayState;

    const inner = !content
        ? <div className="lc-live-output" />
        : content.kind === 'media' && content.mediaType === 'video'
            ? <LiveVideo key={content.key} content={content} outputRatio={outputRatio} videoRef={videoRef} onReady={onVideoReady} onStatus={reportStatus} />
        : content.kind === 'media'
            ? <LiveMedia content={content} outputRatio={outputRatio} />
            : <LiveSlide content={content} outputRatio={outputRatio} />;

    return (
        <div style={{ ...transitionStyle(visible, transitionRef.current), position: 'fixed', inset: 0 }}>
            {inner}
        </div>
    );
}

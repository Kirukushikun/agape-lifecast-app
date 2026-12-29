import { useState, useEffect, useRef, useCallback } from 'react';
import { router } from '@inertiajs/react';
import type { SelectedSong, SavedVerse, MediaFile, SlideDeck, ThemeData, TextStyleData } from '@/pages/Console/Index';

const SLIDE_W = 1280;
const SLIDE_H = 720;

function useSlideScale() {
    const outerRef = useRef<HTMLDivElement>(null);
    const innerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const outer = outerRef.current;
        const inner = innerRef.current;
        if (!outer || !inner) return;

        const update = () => {
            const scale   = outer.clientWidth / SLIDE_W;
            const scaledH = SLIDE_H * scale;
            const offsetY = Math.max(0, (outer.clientHeight - scaledH) / 2);
            inner.style.transform = `translate(0,${offsetY}px) scale(${scale})`;
        };

        update();
        const ro = new ResizeObserver(update);
        ro.observe(outer);
        return () => ro.disconnect();
    }, []);

    return { outerRef, innerRef };
}

function useViewportRatio(outputRatio: string) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewportRef  = useRef<HTMLDivElement>(null);
    const [vpHeight, setVpHeight] = useState(720);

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

type LiveSnapshot =
    | { kind: 'slide'; song: SelectedSong; slideIdx: number }
    | { kind: 'verse'; verse: SavedVerse }
    | null;

interface SlideCanvasProps {
    label: string | null;
    text: string;
    blank?: boolean;
    songTitle: string;
    theme: { css_bg: string; text_color: string } | null;
    textStyle: TextStyleData;
    outputRatio: string;
}

function SlideCanvas({ label, text, blank = false, songTitle, theme, textStyle, outputRatio }: SlideCanvasProps) {
    const { containerRef, viewportRef, vpHeight } = useViewportRatio(outputRatio);
    const fontScale   = vpHeight > 0 ? vpHeight / 720 : 1;
    const isImageBg   = theme?.css_bg.startsWith('url(');
    const screenStyle = theme
        ? { background: theme.css_bg, ...(isImageBg ? { backgroundSize: 'cover', backgroundPosition: 'center' } : {}) }
        : { background: '#111' };
    const contentStyle = {
        ...screenStyle,
        justifyContent: textStyle.textPos === 'top' ? 'flex-start' : textStyle.textPos === 'bottom' ? 'flex-end' : 'center',
    };
    const lyricStyle: React.CSSProperties = {
        color:       textStyle.textColor,
        fontFamily:  textStyle.font,
        fontSize:    `${Math.round(textStyle.fontSize * fontScale)}px`,
        fontWeight:  textStyle.bold ? 700 : 400,
        fontStyle:   textStyle.italic ? 'italic' : 'normal',
        textShadow:  textStyle.shadow ? '0 2px 8px rgba(0,0,0,0.85)' : 'none',
        textAlign:   textStyle.textAlign,
        lineHeight:  textStyle.lineSpacing,
    };

    return (
        <div ref={containerRef} className={`lc-preview-screen${blank ? ' is-blank' : ''}`} style={screenStyle}>
            <div className="lc-screen-ambient" />
            <div ref={viewportRef} className="lc-output-viewport">
                <div className="lc-slide-content" style={contentStyle}>
                    {label && <span className="lc-verse-label" style={{ color: textStyle.labelColor }}>{label}</span>}
                    <div
                        className="lc-lyric-text"
                        style={lyricStyle}
                        suppressHydrationWarning
                        dangerouslySetInnerHTML={{ __html: text.replace(/\n/g, '<br>') }}
                    />
                    <span className="lc-song-title" style={{ color: textStyle.labelColor }}>{songTitle}</span>
                </div>
            </div>
        </div>
    );
}

function SlideThumbnail({ text, theme, textStyle: ts, active, onClick }: {
    label: string | null;
    text: string;
    songTitle: string;
    theme: { css_bg: string; text_color: string } | null;
    textStyle: TextStyleData;
    active: boolean;
    onClick: () => void;
}) {
    const { outerRef, innerRef } = useSlideScale();
    const isImageBg = theme?.css_bg.startsWith('url(');
    const bgStyle   = theme
        ? { background: theme.css_bg, ...(isImageBg ? { backgroundSize: 'cover', backgroundPosition: 'center' } : {}) }
        : {};
    const textStyle = { color: ts.textColor };

    return (
        <div
            ref={outerRef}
            className={`lc-slide-thumb${active ? ' active' : ''}`}
            style={{ padding: 0 }}
            onClick={onClick}
        >
            <div ref={innerRef} className="lc-slide-inner" style={bgStyle}>
                <div className="lc-screen-slide">
                    <div
                        className="lc-lyric-text"
                        style={textStyle}
                        dangerouslySetInnerHTML={{ __html: text.replace(/\n/g, '<br>') }}
                    />
                </div>
            </div>
        </div>
    );
}

const fmtTime = (s: number) => {
    const t = Math.max(0, Math.floor(s || 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/** Shared transport bar for Preview and Live (seekable only when onSeek is given). */
function Transport({ tone, playing, time, duration, onToggle, onRestart, onSkip, onSeek, note }: {
    tone: 'preview' | 'live';
    playing: boolean;
    time: number;
    duration: number;
    onToggle: () => void;
    onRestart?: () => void;
    onSkip?: (delta: number) => void;
    onSeek?: (t: number) => void;
    note?: string;
}) {
    const pct = duration ? Math.min(100, (time / duration) * 100) : 0;

    return (
        <div className={`lc-tp lc-tp-${tone}`}>
            {onRestart && (
                <button className="lc-tp-btn" onClick={onRestart} title="Restart from the beginning">
                    <i className="fa-solid fa-backward-step"></i>
                </button>
            )}
            {onSkip && (
                <button className="lc-tp-btn lc-tp-skip" onClick={() => onSkip(-10)} title="Back 10 seconds">
                    <i className="fa-solid fa-rotate-left"></i><span>10</span>
                </button>
            )}
            <button className="lc-tp-play" onClick={onToggle} title={playing ? 'Pause' : 'Play'}>
                <i className={`fa-solid ${playing ? 'fa-pause' : 'fa-play'}`}></i>
            </button>
            {onSkip && (
                <button className="lc-tp-btn lc-tp-skip" onClick={() => onSkip(10)} title="Forward 10 seconds">
                    <i className="fa-solid fa-rotate-right"></i><span>10</span>
                </button>
            )}
            <span className="lc-tp-time">{fmtTime(time)}</span>
            {onSeek ? (
                <input
                    type="range"
                    className="lc-tp-track is-seekable"
                    style={{ '--pct': `${pct}%` } as React.CSSProperties}
                    min={0}
                    max={duration || 1}
                    step={0.1}
                    value={time}
                    onChange={e => onSeek(parseFloat(e.target.value))}
                />
            ) : (
                <div className="lc-tp-track" style={{ '--pct': `${pct}%` } as React.CSSProperties}><div /></div>
            )}
            <span className="lc-tp-time lc-tp-remaining">{duration ? `-${fmtTime(duration - time)}` : '--:--'}</span>
            {note && <span className="lc-tp-note">{note}</span>}
        </div>
    );
}

/** Local playback state for a Preview <video>/<audio> element. */
function usePreviewPlayer<T extends HTMLMediaElement>(ref: React.RefObject<T | null>, initialDuration = 0) {
    const [playing, setPlaying] = useState(false);
    const [time, setTime]       = useState(0);
    const [duration, setDur]    = useState(initialDuration);

    const events = {
        onLoadedMetadata: (e: React.SyntheticEvent<T>) => { const d = e.currentTarget.duration; if (isFinite(d)) setDur(d); },
        onTimeUpdate:     (e: React.SyntheticEvent<T>) => setTime(e.currentTarget.currentTime),
        onPlay:  () => setPlaying(true),
        onPause: () => setPlaying(false),
        onEnded: () => setPlaying(false),
    };
    const toggle = () => {
        const el = ref.current;
        if (!el) return;
        if (el.paused) el.play().catch(() => {}); else el.pause();
    };
    const seek = (t: number) => { if (ref.current) ref.current.currentTime = t; setTime(t); };

    return { playing, time, duration, events, toggle, seek };
}

/** Preview of a staged media file. Video: muted, free scrubbing. Audio: simple local player. */
function PreviewMediaScreen({ file, outputRatio, volume }: { file: MediaFile; outputRatio: string; volume: number }) {
    if (file.type === 'video') return <VideoPreview file={file} outputRatio={outputRatio} />;
    if (file.type === 'audio') return <AudioPreview file={file} volume={volume} />;
    return <MediaScreen file={file} outputRatio={outputRatio} />;
}

function VideoPreview({ file, outputRatio }: { file: MediaFile; outputRatio: string }) {
    const ref = useRef<HTMLVideoElement>(null);
    const p = usePreviewPlayer(ref, file.duration_seconds ?? 0);

    return (
        <>
            <div className="lc-preview-screen lc-media-screen lc-video-screen" onClick={p.toggle}>
                <div className="lc-media-slide" style={{ aspectRatio: outputRatio }}>
                    <video ref={ref} src={file.url} className="lc-media-img" muted playsInline preload="metadata" {...p.events} />
                </div>
                {!p.playing && <div className="lc-tp-bigplay"><i className="fa-solid fa-play"></i></div>}
            </div>
            <Transport tone="preview" playing={p.playing} time={p.time} duration={p.duration} onToggle={p.toggle} onSeek={p.seek} note="Muted" />
        </>
    );
}

function AudioPreview({ file, volume }: { file: MediaFile; volume: number }) {
    const ref = useRef<HTMLAudioElement>(null);
    const p = usePreviewPlayer(ref, file.duration_seconds ?? 0);

    useEffect(() => { if (ref.current) ref.current.volume = volume; }, [volume]);

    return (
        <>
            <div className="lc-preview-screen lc-audio-preview">
                <audio ref={ref} src={file.url} preload="metadata" {...p.events} />
                <div className={`lc-audio-disc${p.playing ? ' spinning' : ''}`}><i className="fa-solid fa-music"></i></div>
                <div className="lc-audio-title" title={file.title}>{file.title}</div>
                <div className="lc-audio-note">Plays on this computer only, not on Live</div>
            </div>
            <Transport tone="preview" playing={p.playing} time={p.time} duration={p.duration} onToggle={p.toggle} onSeek={p.seek} />
        </>
    );
}

/** Muted copy of the live video shown on the console's Live monitor. */
function LiveVideoMirror({ file, outputRatio, videoRef }: { file: MediaFile; outputRatio: string; videoRef: React.RefObject<HTMLVideoElement | null> }) {
    return (
        <div className="lc-preview-screen lc-media-screen lc-video-screen">
            <div className="lc-media-slide" style={{ aspectRatio: outputRatio }}>
                <video ref={videoRef} src={file.url} className="lc-media-img" muted autoPlay playsInline loop={file.is_looping} />
            </div>
        </div>
    );
}

function MediaScreen({ file, outputRatio }: { file: MediaFile; outputRatio: string }) {
    return (
        <div className="lc-preview-screen lc-media-screen">
            <img src={file.url} aria-hidden className="lc-media-ambient" />
            <div className="lc-media-slide" style={{ aspectRatio: outputRatio }}>
                <img src={file.url} alt={file.title} className="lc-media-img" />
            </div>
        </div>
    );
}

function DeckSlideScreen({ url, alt, outputRatio }: { url: string; alt: string; outputRatio: string }) {
    return (
        <div className="lc-preview-screen lc-media-screen">
            <img src={url} aria-hidden className="lc-media-ambient" />
            <div className="lc-media-slide" style={{ aspectRatio: outputRatio }}>
                <img src={url} alt={alt} className="lc-media-img" />
            </div>
        </div>
    );
}

function renderLiveScreen(snapshot: LiveSnapshot, liveMedia: MediaFile | null, isBlank: boolean, liveMediaKey: number, blankTheme: ThemeData | null, outputRatio: string, textStyle: TextStyleData, mirrorRef: React.RefObject<HTMLVideoElement | null>) {
    if (isBlank)    return <SlideCanvas label={null} text="" blank songTitle="" theme={blankTheme} textStyle={textStyle} outputRatio={outputRatio} />;
    if (liveMedia?.type === 'video') return <LiveVideoMirror key={liveMediaKey} file={liveMedia} outputRatio={outputRatio} videoRef={mirrorRef} />;
    if (liveMedia)  return <MediaScreen key={liveMediaKey} file={liveMedia} outputRatio={outputRatio} />;
    if (!snapshot)  return <div className="lc-preview-screen is-blank" />;

    if (snapshot.kind === 'verse') {
        const { verse } = snapshot;
        return <SlideCanvas label={verse.reference} text={verse.content} blank={isBlank} songTitle={verse.translation} theme={verse.theme} textStyle={textStyle} outputRatio={outputRatio} />;
    }

    const slide = snapshot.song.slides[snapshot.slideIdx];
    if (!slide) return <div className="lc-preview-screen is-blank" />;
    return <SlideCanvas label={slide.label} text={slide.content} blank={isBlank} songTitle={snapshot.song.title} theme={snapshot.song.theme} textStyle={textStyle} outputRatio={outputRatio} />;
}

export default function PreviewArea({ selectedSong, selectedVerse, selectedDeck, previewMedia, previewMediaKey, volume, onVolumeChange, liveMedia, liveMediaKey, onMediaLive, blankTheme, outputRatio, textStyle }: {
    selectedSong: SelectedSong | null;
    selectedVerse: SavedVerse | null;
    selectedDeck: SlideDeck | null;
    previewMedia: MediaFile | null;
    previewMediaKey: number;
    volume: number;
    onVolumeChange: (v: number) => void;
    liveMedia: MediaFile | null;
    liveMediaKey: number;
    onMediaLive: (file: MediaFile | null) => void;
    blankTheme: ThemeData | null;
    outputRatio: string;
    textStyle: TextStyleData;
}) {
    const slides = selectedSong?.slides ?? [];

    const [activeThumb, setActiveThumb]       = useState(0);
    const [previewIdx, setPreviewIdx]         = useState(0);
    const [activeDeckSlide, setActiveDeckSlide] = useState(0);
    const [liveSnapshot, setLiveSnapshot]     = useState<LiveSnapshot>(null);
    const [liveClick, setLiveClick]           = useState(false);
    const [isBlank, setIsBlank]               = useState(false);
    const [navigating, setNavigating]         = useState(false);

    // ── Live window broadcast ──
    const channelRef   = useRef<BroadcastChannel | null>(null);
    const buildMessage = useCallback(() => {
        const ts = textStyle;
        if (isBlank) {
            return { type: 'state', content: { kind: 'slide', label: null, text: '', songTitle: '', theme: blankTheme ? { css_bg: blankTheme.css_bg, text_color: blankTheme.text_color } : null, blank: true, textStyle: ts }, outputRatio };
        }
        if (liveMedia) {
            return { type: 'state', content: { kind: 'media', mediaType: liveMedia.type === 'video' ? 'video' : 'image', key: liveMediaKey, loop: liveMedia.is_looping, url: liveMedia.url, title: liveMedia.title }, outputRatio };
        }
        if (liveSnapshot?.kind === 'verse') {
            const { verse } = liveSnapshot;
            return { type: 'state', content: { kind: 'slide', label: verse.reference, text: verse.content, songTitle: verse.translation, theme: verse.theme, blank: false, textStyle: ts }, outputRatio };
        }
        if (liveSnapshot?.kind === 'slide') {
            const slide = liveSnapshot.song.slides[liveSnapshot.slideIdx];
            return { type: 'state', content: slide ? { kind: 'slide', label: slide.label, text: slide.content, songTitle: liveSnapshot.song.title, theme: liveSnapshot.song.theme, blank: false, textStyle: ts } : null, outputRatio };
        }
        return { type: 'state', content: null, outputRatio };
    }, [isBlank, liveMedia, liveMediaKey, liveSnapshot, outputRatio, blankTheme, textStyle]);

    // ── Live video ──
    // The Live window plays the real video (with sound) and reports its position;
    // the console's Live monitor shows a muted mirror that follows it. With no Live
    // window open, the mirror is the clock.
    const isLiveVideo = !isBlank && liveMedia?.type === 'video';
    const mirrorRef   = useRef<HTMLVideoElement | null>(null);
    const liveStatus  = useRef<{ key: number; time: number; duration: number; paused: boolean; ended: boolean; at: number } | null>(null);
    const [vid, setVid] = useState({ time: 0, duration: 0, paused: false });
    const volumeRef      = useRef(volume);
    const isLiveVideoRef = useRef(isLiveVideo);

    const videoSource = useCallback(() => {
        const s = liveStatus.current;
        if (s && s.key === liveMediaKey && Date.now() - s.at < 1500) return { ...s, fromLive: true };
        const m = mirrorRef.current;
        return m ? { time: m.currentTime, duration: isFinite(m.duration) ? m.duration : 0, paused: m.paused, ended: m.ended, fromLive: false } : null;
    }, [liveMediaKey]);

    const sendVideoCmd = useCallback((cmd: 'play' | 'pause' | 'seek', time?: number) => {
        channelRef.current?.postMessage({ type: 'video-cmd', key: liveMediaKey, cmd, time });
        const m = mirrorRef.current;
        if (!m) return;
        if (time !== undefined) m.currentTime = time;
        if (cmd === 'play') m.play().catch(() => {});
        if (cmd === 'pause') m.pause();
    }, [liveMediaKey]);

    const finishVideo = useCallback(() => {
        onMediaLive(null);
        setIsBlank(true);
    }, [onMediaLive]);

    useEffect(() => {
        if (!isLiveVideo) return;
        const tick = () => {
            const src = videoSource();
            if (!src) return;
            const m = mirrorRef.current;
            if (src.fromLive && m) {
                if (Math.abs(m.currentTime - src.time) > 0.4) m.currentTime = src.time;
                if (src.paused && !m.paused) m.pause();
                if (!src.paused && m.paused && !src.ended) m.play().catch(() => {});
            }
            setVid({ time: src.time, duration: src.duration, paused: src.paused });
            if (src.ended && !liveMedia?.is_looping) finishVideo();
        };
        const id = setInterval(tick, 250);
        return () => clearInterval(id);
    }, [isLiveVideo, videoSource, finishVideo, liveMedia]);

    const videoToggle  = () => sendVideoCmd(vid.paused ? 'play' : 'pause');
    const videoRestart = () => sendVideoCmd('play', 0);
    const videoSkip    = (delta: number) => {
        const src = videoSource();
        if (!src) return;
        const max = src.duration ? src.duration - 0.25 : src.time + delta;
        sendVideoCmd(src.paused ? 'pause' : 'play', Math.max(0, Math.min(max, src.time + delta)));
    };

    useEffect(() => {
        const ch = new BroadcastChannel('lifecast-live');
        channelRef.current = ch;
        ch.onmessage = (e) => {
            if (e.data?.type === 'request-state') {
                ch.postMessage(buildMessage());
                ch.postMessage({ type: 'volume', value: volumeRef.current });
                // A Live window opened mid-video joins at the current position
                const m = mirrorRef.current;
                if (m && isLiveVideoRef.current) {
                    ch.postMessage({ type: 'video-cmd', key: liveMediaKey, cmd: m.paused ? 'pause' : 'play', time: m.currentTime });
                }
            } else if (e.data?.type === 'video-status') {
                liveStatus.current = { ...e.data, at: Date.now() };
            }
        };
        return () => { ch.close(); channelRef.current = null; };
    }, [buildMessage, liveMediaKey]);

    useEffect(() => {
        channelRef.current?.postMessage(buildMessage());
    }, [buildMessage]);

    useEffect(() => { isLiveVideoRef.current = isLiveVideo; }, [isLiveVideo]);
    useEffect(() => {
        volumeRef.current = volume;
        channelRef.current?.postMessage({ type: 'volume', value: volume });
    }, [volume]);

    useEffect(() => {
        const offStart  = router.on('start',  () => setNavigating(true));
        const offFinish = router.on('finish', () => setNavigating(false));
        return () => { offStart(); offFinish(); };
    }, []);

    const isOnAir = !!liveMedia || !!liveSnapshot;

    // Reset song/verse preview when selection changes
    useEffect(() => {
        setActiveThumb(0);
        setPreviewIdx(0);
    }, [selectedSong?.id, selectedVerse?.id]);

    // Reset deck slide position when a new deck is selected
    useEffect(() => {
        setActiveDeckSlide(0);
    }, [selectedDeck?.id]);

    // Clear blank whenever something new is sent live from outside PreviewArea
    useEffect(() => {
        if (liveMedia) setIsBlank(false);
    }, [liveMedia]);

    const isDeckMode = !previewMedia && !!selectedDeck && selectedDeck.status === 'ready' && selectedDeck.slides.length > 0;
    const isMediaMode = !!previewMedia;

    // Bumped to reset the Preview video to the start after it's sent live
    const [previewReset, setPreviewReset] = useState(0);

    const sendLive = (snapshot: LiveSnapshot) => {
        setLiveSnapshot(snapshot);
        setIsBlank(false);
        onMediaLive(null);
    };

    const handleThumbClick = (idx: number) => {
        setActiveThumb(idx);
        if (liveClick && selectedSong) {
            sendLive({ kind: 'slide', song: selectedSong, slideIdx: idx });
        } else {
            setPreviewIdx(idx);
        }
    };

    const handleDeckSlideClick = (idx: number) => {
        setActiveDeckSlide(idx);
        if (liveClick && selectedDeck) {
            sendDeckSlideLive(idx);
        }
    };

    const sendDeckSlideLive = (idx: number) => {
        if (!selectedDeck) return;
        const slide = selectedDeck.slides[idx];
        if (!slide) return;
        onMediaLive({
            id: -slide.id,
            folder_id: null,
            title: `${selectedDeck.title} — Slide ${slide.sort_order}`,
            type: 'image',
            extension: 'png',
            mime_type: 'image/png',
            file_size: 0,
            width: null,
            height: null,
            duration_seconds: null,
            is_looping: false,
            url: slide.url,
        });
    };

    const handleSendLive = () => {
        if (previewMedia) {
            if (previewMedia.type === 'audio') return;
            onMediaLive(previewMedia);
            if (previewMedia.type === 'video') setPreviewReset(n => n + 1);
        } else if (isDeckMode) {
            sendDeckSlideLive(activeDeckSlide);
            // advance deck slide
            const next = Math.min(selectedDeck!.slides.length - 1, activeDeckSlide + 1);
            setActiveDeckSlide(next);
        } else if (selectedVerse) {
            sendLive({ kind: 'verse', verse: selectedVerse });
        } else if (selectedSong && slides[previewIdx]) {
            sendLive({ kind: 'slide', song: selectedSong, slideIdx: previewIdx });
            // advance to next slide preview (only if not last slide)
            if (!liveClick && previewIdx < slides.length - 1) {
                const next = previewIdx + 1;
                setPreviewIdx(next);
                setActiveThumb(next);
            }
        }
    };

    // Blank stops a live video (it doesn't resume on Unblank)
    const handleBlank = () => {
        if (!isBlank && liveMedia?.type === 'video') {
            onMediaLive(null);
            setIsBlank(true);
            return;
        }
        setIsBlank(v => !v);
    };

    const hasSound = previewMedia?.type === 'audio' || isLiveVideo;

    const handlePrev = () => {
        if (isDeckMode) {
            const next = Math.max(0, activeDeckSlide - 1);
            setActiveDeckSlide(next);
        } else {
            const next = Math.max(0, previewIdx - 1);
            setPreviewIdx(next);
            setActiveThumb(next);
        }
    };

    const handleNext = () => {
        if (isDeckMode) {
            const next = Math.min(selectedDeck!.slides.length - 1, activeDeckSlide + 1);
            setActiveDeckSlide(next);
        } else {
            const next = Math.min(slides.length - 1, previewIdx + 1);
            setPreviewIdx(next);
            setActiveThumb(next);
        }
    };

    // ── Preview screen ──
    const previewSlide = slides[previewIdx];
    const songTitle    = selectedSong?.title ?? '';
    const theme        = selectedSong?.theme ?? null;
    const verseText    = selectedVerse?.content ?? '';
    const verseLabel   = selectedVerse?.reference ?? '';
    const verseMeta    = selectedVerse?.translation ?? '';

    let previewScreen: React.ReactNode;
    if (previewMedia) {
        previewScreen = <PreviewMediaScreen key={`${previewMediaKey}-${previewReset}`} file={previewMedia} outputRatio={outputRatio} volume={volume} />;
    } else if (isDeckMode) {
        const ds = selectedDeck!.slides[activeDeckSlide];
        previewScreen = <DeckSlideScreen url={ds.url} alt={`Slide ${ds.sort_order}`} outputRatio={outputRatio} />;
    } else if (selectedVerse) {
        previewScreen = <SlideCanvas label={verseLabel} text={verseText} songTitle={verseMeta} theme={selectedVerse.theme} textStyle={textStyle} outputRatio={outputRatio} />;
    } else if (previewSlide) {
        previewScreen = <SlideCanvas label={previewSlide.label} text={previewSlide.content} songTitle={songTitle} theme={theme} textStyle={textStyle} outputRatio={outputRatio} />;
    } else {
        previewScreen = <div className="lc-preview-screen is-blank" />;
    }

    // ── Slide list ──
    let slideList: React.ReactNode;
    if (isDeckMode) {
        slideList = selectedDeck!.slides.map((slide, idx) => (
            <div key={slide.id}>
                <div
                    className={`lc-slide-thumb lc-slide-thumb-img${activeDeckSlide === idx ? ' active' : ''}`}
                    onClick={() => handleDeckSlideClick(idx)}
                >
                    <img
                        src={slide.url}
                        alt={`Slide ${slide.sort_order}`}
                        onLoad={e => (e.currentTarget.parentElement as HTMLElement)?.classList.add('loaded')}
                    />
                </div>
                <div className="lc-slide-label">{slide.sort_order}</div>
            </div>
        ));
    } else if (selectedVerse) {
        slideList = (
            <div>
                <SlideThumbnail
                    label={verseLabel}
                    text={verseText}
                    songTitle={verseMeta}
                    theme={selectedVerse.theme}
                    textStyle={textStyle}
                    active={true}
                    onClick={() => {}}
                />
                <div className="lc-slide-label">Verse</div>
            </div>
        );
    } else {
        slideList = slides.map((slide, idx) => (
            <div key={slide.id}>
                <SlideThumbnail
                    label={slide.label}
                    text={slide.content}
                    songTitle={songTitle}
                    theme={theme}
                    textStyle={textStyle}
                    active={activeThumb === idx}
                    onClick={() => handleThumbClick(idx)}
                />
                <div className="lc-slide-label">{slide.label}</div>
            </div>
        ));
    }

    // ── Empty state ──
    if (!previewMedia && !selectedVerse && !selectedDeck && slides.length === 0 && !liveMedia && !liveSnapshot) {
        return (
            <div className="lc-preview-area" style={{ alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ color: 'var(--lc-text-muted)', fontSize: '.85rem', fontFamily: 'Poppins, sans-serif' }}>
                    Select a song, verse, or media from the library to preview.
                </span>
            </div>
        );
    }

    const prevDisabled = isMediaMode || (isDeckMode ? activeDeckSlide === 0 : (!selectedSong || previewIdx === 0));
    const nextDisabled = isMediaMode || (isDeckMode
        ? activeDeckSlide >= selectedDeck!.slides.length - 1
        : (!selectedSong || previewIdx === slides.length - 1));

    const showSlideList = !isMediaMode && (isDeckMode || selectedVerse !== null || slides.length > 0);

    // Show processing/failed message instead of slide list when deck isn't ready
    const deckNotReady = !isMediaMode && !!selectedDeck && !isDeckMode;

    return (
        <div className="lc-preview-area">

            {showSlideList && (
                <div className="lc-slide-list">
                    {navigating
                        ? (slides.length > 0 ? slides : Array(3).fill(null)).map((_, i) => (
                            <div key={i}>
                                <div className="lc-skel-thumb" />
                                <div className="lc-skel-label" />
                            </div>
                        ))
                        : slideList
                    }
                </div>
            )}

            {deckNotReady && (
                <div className="lc-slide-list" style={{ justifyContent: 'flex-start' }}>
                    <div style={{ padding: '16px 10px', fontSize: '.78rem', color: 'var(--lc-text-muted)', textAlign: 'center' }}>
                        {selectedDeck!.status === 'processing'
                            ? '⏳ Converting slides, please wait…'
                            : '❌ Conversion failed. Try re-importing.'}
                    </div>
                </div>
            )}

            <div className="lc-preview-main">

                <div className={`lc-dual-screens${liveClick ? ' live-click-mode' : ''}`}>

                    <div className="lc-screen-col lc-col-preview">
                        <div className="lc-screen-label">
                            <span className="lc-label-text">Preview</span>
                            <span className="lc-label-badge">Staged</span>
                        </div>
                        {previewScreen}
                    </div>

                    <div className={`lc-screen-col lc-col-live${isOnAir ? ' on-air' : ''}`}>
                        <div className="lc-screen-label">
                            <span className="lc-label-text">Live</span>
                            <span className="lc-label-badge">
                                <span className="lc-pulse-dot" />
                                {isOnAir ? 'ON AIR' : 'OFFLINE'}
                            </span>
                        </div>
                        {renderLiveScreen(liveSnapshot, liveMedia, isBlank, liveMediaKey, blankTheme, outputRatio, textStyle, mirrorRef)}
                        {isLiveVideo && (
                            <Transport
                                tone="live"
                                playing={!vid.paused}
                                time={vid.time}
                                duration={vid.duration}
                                onToggle={videoToggle}
                                onRestart={videoRestart}
                                onSkip={videoSkip}
                            />
                        )}
                    </div>

                </div>

                <div className="lc-preview-controls">
                    <div className="lc-ctrl-left">
                        <label
                            className={`lc-live-click-wrap${liveClick ? ' active' : ''}`}
                            title="Click any slide to instantly send to Live"
                            onClick={() => setLiveClick(v => !v)}
                        >
                            <div className="lc-mini-track"><div className="lc-mini-thumb" /></div>
                            <span className="lc-live-click-label">Live Click</span>
                        </label>
                    </div>
                    <div className="lc-ctrl-center">
                        <button className="lc-ctrl-btn" onClick={handlePrev} disabled={prevDisabled}><i className="fa-solid fa-caret-left"></i> Prev</button>
                        <button className="lc-ctrl-btn" onClick={handleNext} disabled={nextDisabled}>Next <i className="fa-solid fa-caret-right"></i></button>
                        <div className="lc-ctrl-divider" />
                        <button className="lc-ctrl-btn btn-blank" onClick={handleBlank}>
                            <i className="fa-solid fa-stop"></i> {isBlank ? 'Unblank' : 'Blank Live'}
                        </button>
                        <button
                            className="lc-ctrl-btn btn-live"
                            onClick={handleSendLive}
                            disabled={previewMedia?.type === 'audio'}
                            title={previewMedia?.type === 'audio' ? 'Audio plays from Preview only' : undefined}
                        >
                            <i className="fa-solid fa-play"></i> Send to Live
                        </button>
                    </div>
                    <div className="lc-ctrl-right">
                        <div className={`lc-vol-ctrl${hasSound ? '' : ' disabled'}`} title="Volume for Preview audio and the Live video">
                            <i className="fa-solid fa-volume-low"></i>
                            <input
                                type="range"
                                className="lc-vol-slider"
                                min={0}
                                max={1}
                                step={0.01}
                                value={volume}
                                disabled={!hasSound}
                                onChange={e => onVolumeChange(parseFloat(e.target.value))}
                            />
                        </div>
                    </div>
                </div>

            </div>
        </div>
    );
}

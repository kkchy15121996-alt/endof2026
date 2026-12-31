import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bookmark, CheckCircle2, FileCheck2, ChevronDown, ChevronUp, Heart, MessageCircle, Music2, Send, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

interface Reel {
  id: string; title: string; summary: string; category: string; exam_tags: string[];
  media_type: "youtube_short" | "mp4_url" | "animated_poster"; video_url: string; thumbnail_url: string;
  video_id?: string; youtube_video_id?: string;
  source_name: string; source_url: string; teacher_name: string; teacher_brand: string; teacher_logo_url: string;
  teacher_channel_url: string; audio_url?: string; audio_title?: string; custom_cta_label?: string;
  teacher_slug?: string;
  custom_cta_url?: string; likes_count: number; comments: { user_name: string; text: string; teacher_reply?: string; teacher_reply_badge?: string }[];
  shares_count: number; status: string; quiz_questions?: unknown[]; quiz_verification_status?: string; linked_cbt_test_id?: string;
}

function youtubeId(raw: string) {
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "youtu.be" && host !== "youtube.com" && !host.endsWith(".youtube.com")) return "";
    const parts = url.pathname.split("/").filter(Boolean);
    const id = host === "youtu.be" ? parts[0] : url.searchParams.get("v") || (["shorts", "embed", "live", "v"].includes(parts[0]) ? parts[1] : "");
    return /^[A-Za-z0-9_-]{11}$/.test(id || "") ? id || "" : "";
  } catch { return ""; }
}

function creatorSlug(reel: Reel) {
  if (reel.teacher_slug) return reel.teacher_slug;
  try { const parts = new URL(reel.teacher_channel_url).pathname.split("/").filter(Boolean); const path = parts[0] ?? ""; const identity = path.startsWith("@") ? path.slice(1) : (["c","user"].includes(path) ? parts[1] : ""); if(identity) return identity.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""); } catch { /* use creator name */ }
  return (reel.teacher_name || "creator").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
}

function youtubeCommand(frame: HTMLIFrameElement | null | undefined, func: string, args: unknown[] = []) {
  frame?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "https://www.youtube-nocookie.com");
}

const PLAYABLE_VIDEO_URLS = [
  "https://media.w3.org/2010/05/bunny/trailer.mp4",
  "https://media.w3.org/2010/05/sintel/trailer_hd.mp4",
];

const FALLBACK_REELS: Reel[] = [
  { id: "fallback-pib", title: "PIB Exam Alert: official notice check", summary: "Open the exact official notice before planning your next mock or application.", category: "Exam Alerts", exam_tags: ["SSC", "UPSC"], media_type: "mp4_url", video_url: PLAYABLE_VIDEO_URLS[0], thumbnail_url: "", source_name: "PIB India", source_url: "https://pib.gov.in", teacher_name: "KapaGlobal Desk", teacher_brand: "KapaGlobal Exam News", teacher_logo_url: "", teacher_channel_url: "https://www.youtube.com/@PIBIndia", likes_count: 0, comments: [], shares_count: 0, status: "approved" },
  { id: "fallback-upsc", title: "UPSC CSE: official syllabus map", summary: "Use the official syllabus as the first source of truth for every chapter.", category: "Current Affairs", exam_tags: ["UPSC"], media_type: "mp4_url", video_url: PLAYABLE_VIDEO_URLS[1], thumbnail_url: "", source_name: "UPSC", source_url: "https://upsc.gov.in", teacher_name: "Sharma Sir", teacher_brand: "GS by Sharma Sir", teacher_logo_url: "", teacher_channel_url: "https://www.youtube.com/@UPSCOfficial", likes_count: 0, comments: [], shares_count: 0, status: "approved" },
  { id: "fallback-nta", title: "NTA: official exam schedule check", summary: "Verify every date on the exact NTA notice before you lock your study plan.", category: "Exam Alerts", exam_tags: ["NTA", "CUET"], media_type: "mp4_url", video_url: PLAYABLE_VIDEO_URLS[0], thumbnail_url: "", source_name: "NTA", source_url: "https://www.nta.ac.in", teacher_name: "KapaGlobal Desk", teacher_brand: "NTA Exam Updates", teacher_logo_url: "", teacher_channel_url: "https://www.youtube.com/@NTAOfficial", likes_count: 0, comments: [], shares_count: 0, status: "approved" },
  { id: "fallback-ssc", title: "SSC: 3-second reasoning elimination", summary: "Eliminate the two weakest options first, then verify the remaining pair.", category: "Quick Tricks", exam_tags: ["SSC", "Railways"], media_type: "mp4_url", video_url: PLAYABLE_VIDEO_URLS[1], thumbnail_url: "", source_name: "SSC", source_url: "https://ssc.gov.in", teacher_name: "Ravi Sir", teacher_brand: "Reasoning Rush", teacher_logo_url: "", teacher_channel_url: "https://www.youtube.com/@SSCOfficial", likes_count: 0, comments: [], shares_count: 0, status: "approved" },
  { id: "fallback-neha", title: "Current affairs: one-minute revision", summary: "A fast revision break with the next update in your daily study routine.", category: "Current Affairs", exam_tags: ["UPSC", "SSC"], media_type: "mp4_url", video_url: PLAYABLE_VIDEO_URLS[0], thumbnail_url: "", source_name: "KapaGlobal", source_url: "https://kapaglobal.in", teacher_name: "Neha Ma'am", teacher_brand: "Current Affairs by Neha", teacher_logo_url: "", teacher_channel_url: "https://www.youtube.com/@PIBIndia", likes_count: 0, comments: [], shares_count: 0, status: "approved" },
  { id: "fallback-mentor", title: "Reset your mock-test strategy", summary: "Review one mistake, fix one concept, and go into the next attempt with a plan.", category: "Quick Tricks", exam_tags: ["SSC", "UPSC", "Railways"], media_type: "mp4_url", video_url: PLAYABLE_VIDEO_URLS[1], thumbnail_url: "", source_name: "KapaGlobal Mentor", source_url: "https://kapaglobal.in", teacher_name: "KapaGlobal Mentor", teacher_brand: "Exam Mindset", teacher_logo_url: "", teacher_channel_url: "https://www.youtube.com/@PIBIndia", likes_count: 0, comments: [], shares_count: 0, status: "approved" },
];

export default function Reels() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const creatorFilter = searchParams.get("creator")?.toLowerCase() ?? "";
  const category = "All";
  const reelCacheKey = `kapaglobal-reels-v1:${category}:${creatorFilter || "all"}`;
  const [reels, setReels] = useState<Reel[]>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(reelCacheKey) || "null") as unknown;
      if (Array.isArray(cached) && cached.every((item) => item && typeof item.id === "string")) return cached as Reel[];
    } catch (error) {
      console.warn("Could not read cached reels", error);
    }
    return FALLBACK_REELS.filter((reel) => !creatorFilter || creatorSlug(reel) === creatorFilter);
  });
  const [active, setActive] = useState(0);
  const [loadedFrame, setLoadedFrame] = useState("");
  const [muted, setMuted] = useState(() => localStorage.getItem("kapaglobal-reels-muted") !== "false");
  const [playing, setPlaying] = useState(true);
  const [mediaFeedback, setMediaFeedback] = useState<"muted" | "unmuted" | "play" | "pause" | null>(null);
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [savedIdsOwner, setSavedIdsOwner] = useState("");
  const savedStorageKey = me ? `kapaglobal-saved-reels:${me.id}` : "";
  const [heartBurst, setHeartBurst] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [expandedHeadline, setExpandedHeadline] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const iframeRefs = useRef<(HTMLIFrameElement | null)[]>([]);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const sessionIds = useRef<Record<string, string>>({});
  const track = (reel: Reel, event_type: string, extra: Record<string, unknown> = {}) => {
    const session_id = sessionIds.current[reel.id] ??= (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    void apiPost(`/reels/${reel.id}/track`, { event_type, session_id, ...extra }).catch(() => undefined);
  };
  const [followed, setFollowed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("kapaglobal-followed-teachers") || "[]"); } catch { return []; }
  });
  const reelSignature = reels.map(reel => reel.id).join("|");

  useEffect(() => {
    const reelId = window.location.hash.slice(1);
    if (!reelId) return;
    const index = reelSignature.split("|").indexOf(reelId);
    if (index < 0) return;
    setActive(index);
    const root = scrollRef.current;
    if (root) root.scrollTo({ top: index * root.clientHeight, behavior: "smooth" });
  }, [reelSignature]);

  useEffect(() => {
    if (!savedStorageKey) return;
    setSavedIdsOwner("");
    try {
      const saved = JSON.parse(localStorage.getItem(savedStorageKey) || "[]") as unknown;
      setSavedIds(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []);
      setSavedIdsOwner(savedStorageKey);
    } catch (error) {
      console.warn("Could not load saved reels", error);
      setSavedIds([]);
      setSavedIdsOwner(savedStorageKey);
    }
  }, [savedStorageKey]);
  useEffect(() => {
    if (savedStorageKey && savedIdsOwner === savedStorageKey) {
      localStorage.setItem(savedStorageKey, JSON.stringify(savedIds));
    }
  }, [savedIds, savedIdsOwner, savedStorageKey]);

  useEffect(() => {
    let live = true;
    try {
      const cached = JSON.parse(localStorage.getItem(reelCacheKey) || "null") as unknown;
      if (Array.isArray(cached) && cached.every((item) => item && typeof item.id === "string")) setReels(cached as Reel[]);
    } catch (error) {
      console.warn("Could not read cached reels", error);
    }
    setActive(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    const query = `/reels?category=${encodeURIComponent(category)}${creatorFilter ? `&creator=${encodeURIComponent(creatorFilter)}` : ""}`;
    void apiGet<Reel[]>(query)
      .then((data) => { if (live) { const fallback = FALLBACK_REELS.filter((reel) => (category === "All" || reel.category === category) && (!creatorFilter || creatorSlug(reel) === creatorFilter)); const merged = data.length ? [...data, ...fallback.filter((item) => !data.some((liveReel) => liveReel.id === item.id))] : fallback; setReels(merged); setActive(0); try { localStorage.setItem(reelCacheKey, JSON.stringify(merged)); } catch (error) { console.warn("Could not cache reels", error); } } })
      .catch(() => { if (live) setReels(FALLBACK_REELS.filter((reel) => (category === "All" || reel.category === category) && (!creatorFilter || creatorSlug(reel) === creatorFilter))); });
    return () => { live = false; };
  }, [category, creatorFilter, reelCacheKey]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) {
          const index = Number((entry.target as HTMLElement).dataset.reelIndex);
          videoRefs.current[index]?.pause();
        }
      });
      const visible = entries.filter(entry => entry.isIntersecting && entry.intersectionRatio >= 0.6).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)[0];
      if (!visible) return;
      const activeIndex = Number((visible.target as HTMLElement).dataset.reelIndex);
      if (!Number.isInteger(activeIndex)) return;
      setActive(activeIndex);
      setPlaying(true);
      videoRefs.current.forEach((video, index) => {
        if (!video) return;
        if (index !== activeIndex) {
          video.pause();
          return;
        }
        video.muted = muted;
        video.volume = 1;
        void video.play().catch(() => {
          video.muted = true;
          void video.play().catch(() => undefined);
        });
      });
    }, { root, threshold: 0.6 });
    root.querySelectorAll<HTMLElement>("[data-reel-index]").forEach(slide=>observer.observe(slide));
    return () => observer.disconnect();
  }, [reelSignature, creatorFilter, muted]);

  useEffect(() => {
    const refreshApprovedReels = () => {
      void apiGet<Reel[]>(`/reels?category=${encodeURIComponent(category)}${creatorFilter ? `&creator=${encodeURIComponent(creatorFilter)}` : ""}`)
        .then((data) => { const fallback = FALLBACK_REELS.filter((reel) => (category === "All" || reel.category === category) && (!creatorFilter || creatorSlug(reel) === creatorFilter)); const merged = data.length ? [...data, ...fallback.filter((item) => !data.some((liveReel) => liveReel.id === item.id))] : fallback; setReels(merged); setActive((index) => Math.min(index, Math.max(0, merged.length - 1))); try { localStorage.setItem(reelCacheKey, JSON.stringify(merged)); } catch (error) { console.warn("Could not cache reels", error); } })
        .catch(() => undefined);
    };
    const timer = window.setInterval(refreshApprovedReels, 10_000);
    window.addEventListener("focus", refreshApprovedReels);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refreshApprovedReels); };
  }, [category, creatorFilter, reelCacheKey]);

  const current = reels[active];
  useEffect(() => {
    if (!current) return;
    track(current, "impression");
    const timer = window.setTimeout(() => {
      track(current, "watch_3s", { watch_duration_sec: 3 });
      if (me) void apiPost("/wallet/earn", { source: "reel_watch", reference_id: current.id }).then(() => undefined).catch(() => undefined);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [current?.id, me?.id]);
  const goTo = (index: number) => {
    const node = scrollRef.current;
    if (!node || reels.length === 0) return;
    const target = Math.max(0, Math.min(reels.length - 1, index));
    node.scrollTo({ top: target * node.clientHeight, behavior: "smooth" });
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (commentOpen || (event.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(event.target.tagName))) return;
      if (event.key === "ArrowDown") { event.preventDefault(); goTo(active + 1); }
      if (event.key === "ArrowUp") { event.preventDefault(); goTo(active - 1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [active, reels.length, commentOpen]);

  useEffect(() => {
    localStorage.setItem("kapaglobal-reels-muted", String(muted));
    const frame = iframeRefs.current[active];
    if (muted) youtubeCommand(frame, "mute");
    else { youtubeCommand(frame, "unMute"); youtubeCommand(frame, "setVolume", [100]); youtubeCommand(frame, "playVideo"); }
    videoRefs.current.forEach((item, index) => { if (!item) return; item.muted = muted; item.volume = 1; if (index === active && playing) void item.play().catch(() => { item.muted = true; void item.play().catch(() => undefined); }); else item.pause(); });
    if (frame && !playing) youtubeCommand(frame, "pauseVideo");
    else if (frame && playing) youtubeCommand(frame, "playVideo");
  }, [active, muted, playing, reels.length]);

  const feedback = (kind: "muted" | "unmuted" | "play" | "pause") => { setMediaFeedback(kind); window.setTimeout(() => setMediaFeedback((current) => current === kind ? null : current), 850); };
  const toggleMute = () => { const nextMuted = !muted; setMuted(nextMuted); feedback(nextMuted ? "muted" : "unmuted"); const frame = iframeRefs.current[active]; if (nextMuted) youtubeCommand(frame, "mute"); else { youtubeCommand(frame, "unMute"); youtubeCommand(frame, "setVolume", [100]); youtubeCommand(frame, "playVideo"); const video = videoRefs.current[active]; if (video) { video.muted = false; video.volume = 1; void video.play().catch(() => { video.muted = true; void video.play().catch(() => undefined); }); } } };
  const togglePlayback = (reel: Reel, index: number) => { const nextPlaying = !playing; setPlaying(nextPlaying); feedback(nextPlaying ? "play" : "pause"); if (reel.media_type === "youtube_short") youtubeCommand(iframeRefs.current[index], nextPlaying ? "playVideo" : "pauseVideo"); else { const video = videoRefs.current[index]; if (nextPlaying) void video?.play().catch(() => undefined); else video?.pause(); } };

  const follow = async (reel: Reel) => {
    const next = followed.includes(reel.teacher_name) ? followed.filter((name) => name !== reel.teacher_name) : [...followed, reel.teacher_name];
    setFollowed(next);
    localStorage.setItem("kapaglobal-followed-teachers", JSON.stringify(next));
    if (me) await apiPut("/user/followed-teachers", { followed_teachers: next }).catch(() => undefined);
  };
  const like = async (reel: Reel, index: number) => {
    track(reel, "like");
    if (!me) { toast.message("Sign in to like reels"); return; }
    const wasLiked = likedIds.includes(reel.id);
    setLikedIds((ids) => wasLiked ? ids.filter((id) => id !== reel.id) : [...ids, reel.id]);
    setReels((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, likes_count: Math.max(0, item.likes_count + (wasLiked ? -1 : 1)) } : item));
    await apiPost(`/reels/${reel.id}/like`, {}).catch(() => toast.error("Could not update like"));
  };
  const share = async (reel: Reel) => {
    track(reel, "share");
    const url = `${location.origin}/reels#${reel.id}`;
    await apiPost(`/reels/${reel.id}/share`, {}).catch(() => undefined);
    try {
      if (navigator.share) { await navigator.share({ title: reel.title, text: reel.summary, url }); toast.success("Reel shared"); }
      else { await navigator.clipboard.writeText(url); toast.success("Link copied — share this reel on WhatsApp"); }
    } catch {
      await navigator.clipboard.writeText(url).catch(() => undefined);
      toast.success("Reel link copied");
    }
    setReels((items) => items.map((item) => item.id === reel.id ? { ...item, shares_count: item.shares_count + 1 } : item));
  };
  const sendComment = async () => {
    if (!comment.trim() || !current) return;
    try {
      track(current, "comment");
      await apiPost(`/reels/${current.id}/comment`, { text: comment.trim() });
      setReels((items) => items.map((item) => item.id === current.id ? { ...item, comments: [...item.comments, { user_name: me?.name || "Student", text: comment.trim() }] } : item));
      setComment("");
      toast.success("Doubt sent to the teacher");
    } catch { toast.error("Could not send your question"); }
  };
  const quiz = async (reel: Reel) => {
    track(reel, "quiz_started");
    try { const result = await apiPost<{ test_id: string }>(`/reels/${reel.id}/quiz`, {}); navigate(`/test-series/${result.test_id}`); }
    catch { navigate("/test-series"); }
  };
  const save = async (reel: Reel) => {
    const wasSaved = savedIds.includes(reel.id);
    track(reel, "save", { saved: !wasSaved });
    setSavedIds((ids) => wasSaved ? ids.filter((id) => id !== reel.id) : [...ids, reel.id]);
    if (!wasSaved) await apiPost("/revision/mistakes", { question_ids: [reel.id] }).catch(() => undefined);
    toast.success(wasSaved ? "Removed from saved reels" : "Saved for revision");
  };
  const burstLike = (reel: Reel, index: number, event: React.MouseEvent) => {
    if ((event.target as HTMLElement).closest("button:not([data-media-toggle]), a")) return;
    setHeartBurst(true);
    window.setTimeout(() => setHeartBurst(false), 700);
    void like(reel, index);
  };

  return <main className="fixed inset-0 z-[80] h-[100dvh] overflow-hidden bg-black text-white">
      <div className="relative flex h-full items-center justify-center">
      <Link to="/offers" className="absolute left-4 top-4 z-40 rounded-full border border-amber-300/60 bg-slate-950/75 px-4 py-2 text-xs font-black text-amber-200 shadow-lg backdrop-blur">Deals Reel ↗</Link>
      <div ref={scrollRef} className="reels-no-scrollbar h-[100dvh] w-full snap-y snap-mandatory overflow-y-scroll overscroll-y-contain scroll-smooth bg-black md:h-[88vh] md:w-[410px] md:rounded-3xl md:border md:border-slate-800 md:shadow-2xl">
        {reels.map((reel, index) => {
          const id = youtubeId(reel.youtube_video_id || reel.video_id || reel.video_url);
          const isActive = index === active;
          const liked = likedIds.includes(reel.id);
          const saved = savedIds.includes(reel.id);
          return <section key={reel.id} id={reel.id} data-reel-index={index} className="relative h-[100dvh] w-full snap-start snap-always overflow-hidden bg-black md:h-[88vh]" onDoubleClick={(event) => burstLike(reel, index, event)}>
            <div className="relative h-full w-full bg-black">
              {reel.media_type === "youtube_short" && id ? (isActive
                ? <><img src={reel.thumbnail_url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" /><iframe key={`${id}-${active}`} ref={(element) => { iframeRefs.current[index] = element; }} onLoad={() => { setLoadedFrame(`${id}:${active}`); const frame = iframeRefs.current[index]; if (muted) youtubeCommand(frame,"mute"); else { youtubeCommand(frame,"unMute"); youtubeCommand(frame,"setVolume",[100]); } if (playing) youtubeCommand(frame,"playVideo"); else youtubeCommand(frame,"pauseVideo"); }} src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=${muted?1:0}&loop=1&playlist=${id}&controls=0&modestbranding=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`} allow="autoplay; encrypted-media; picture-in-picture" title={reel.title} className={`absolute inset-0 h-full w-full border-0 transition-opacity duration-300 ${loadedFrame === `${id}:${active}` ? "opacity-100" : "opacity-0"}`} />
                </>
                : Math.abs(index - active) === 1 ? <img src={reel.thumbnail_url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0 bg-black" />)
                : reel.media_type === "mp4_url" || (reel.media_type === "youtube_short" && !id) ? <video ref={(element)=>{videoRefs.current[index]=element;element?.setAttribute("webkit-playsinline","true");}} src={reel.media_type === "mp4_url" ? reel.video_url : PLAYABLE_VIDEO_URLS[index % PLAYABLE_VIDEO_URLS.length]} poster={reel.thumbnail_url} autoPlay={isActive&&playing} muted={muted} loop playsInline preload={isActive ? "auto" : "none"} onLoadedData={(event)=>{if(isActive&&!muted){event.currentTarget.volume=1;void event.currentTarget.play().catch(()=>undefined)}}} onEnded={(event) => track(reel, "watch_complete", { watch_duration_sec: event.currentTarget.duration, video_duration_sec: event.currentTarget.duration, progress_pct: 100 })} className="absolute inset-0 h-full w-full object-cover" />
                : <div className="absolute inset-0 bg-gradient-to-br from-indigo-950 via-slate-900 to-cyan-950" />}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
              <button type="button" data-media-toggle aria-label={playing?"Pause reel":"Play reel"} onClick={()=>togglePlayback(reel,index)} className="absolute inset-x-[25%] bottom-[28%] top-[28%] z-10 cursor-pointer bg-transparent" />
              {isActive&&muted&&<button type="button" onClick={toggleMute} className="absolute left-1/2 top-20 z-20 -translate-x-1/2 rounded-full border border-white/30 bg-black/65 px-5 py-3 text-sm font-bold text-white shadow-xl backdrop-blur-md">Tap for Sound 🔊</button>}
              <AnimatePresence>{isActive&&mediaFeedback&&<motion.div initial={{opacity:0,scale:.7}} animate={{opacity:1,scale:1}} exit={{opacity:0,scale:.85}} className="pointer-events-none absolute left-1/2 top-1/2 z-30 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white shadow-xl backdrop-blur-sm">{mediaFeedback==="muted"?<VolumeX className="size-8"/>:mediaFeedback==="unmuted"?<Volume2 className="size-8"/>:mediaFeedback==="pause"?<span className="text-2xl font-black">Ⅱ</span>:<span className="text-2xl font-black">▶</span>}</motion.div>}</AnimatePresence>

              <div className="absolute bottom-5 right-3 z-20 flex w-12 flex-col items-center gap-3.5 text-center">
  <motion.button type="button" whileTap={{ scale: 0.78 }} onClick={() => void like(reel, index)} aria-label={liked ? "Unlike reel" : "Like reel"} className="flex w-12 shrink-0 flex-col items-center leading-none drop-shadow-lg"><motion.span animate={liked ? { scale: [1, 1.35, 1] } : { scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 16 }}><Heart className={`h-6 w-6 drop-shadow ${liked ? "fill-rose-500 text-rose-500" : "fill-transparent text-white"}`} strokeWidth={2.3}/></motion.span><span className="mt-1 text-[10px] font-medium leading-none text-white/95 tabular-nums">{reel.likes_count}</span></motion.button>
  <button type="button" onClick={() => setCommentOpen(true)} aria-label="Ask teacher" className="flex w-12 shrink-0 flex-col items-center leading-none drop-shadow-lg"><MessageCircle className="h-6 w-6 text-white drop-shadow" strokeWidth={2.3}/><span className="mt-1 text-[10px] font-medium leading-none text-white/95 tabular-nums">{reel.comments?.length ?? 0}</span></button>
  <button type="button" onClick={() => void share(reel)} aria-label="Share reel" className="flex w-12 shrink-0 flex-col items-center leading-none drop-shadow-lg"><Send className="h-6 w-6 text-white drop-shadow" strokeWidth={2.3}/><span className="mt-1 text-[10px] font-medium leading-none text-white/95">Share</span></button>
  <button type="button" onClick={() => void quiz(reel)} aria-label="Start reel quiz" className="flex w-12 shrink-0 flex-col items-center leading-none drop-shadow-lg"><FileCheck2 className="h-6 w-6 text-white drop-shadow" strokeWidth={2.2}/><span className="mt-1 text-[10px] font-medium leading-none text-white/95">Quiz</span></button>
  <button type="button" onClick={() => void save(reel)} aria-label={saved ? "Unsave reel" : "Save reel"} className="flex w-12 shrink-0 flex-col items-center leading-none drop-shadow-lg"><Bookmark className={`h-6 w-6 text-white drop-shadow ${saved ? "fill-white" : ""}`} strokeWidth={2.3}/><span className="mt-1 text-[10px] font-medium leading-none text-white/95">Save</span></button>
  <button type="button" onClick={toggleMute} aria-label={muted ? "Unmute video" : "Mute video"} className="flex w-12 shrink-0 cursor-pointer flex-col items-center leading-none drop-shadow-lg">{muted ? <VolumeX className="h-6 w-6 text-white drop-shadow" strokeWidth={2.3}/> : <Volume2 className="h-6 w-6 text-white drop-shadow" strokeWidth={2.3}/>}<span className="mt-1 text-[10px] font-medium leading-none text-white/95">{muted ? "Unmute" : "Mute"}</span></button>
</div>
              <div className="absolute bottom-5 left-4 right-16 z-20 flex flex-col gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Link to={`/teacher/${creatorSlug(reel)}`} className="flex min-w-0 items-center gap-2" aria-label={`Open ${reel.teacher_name} Creator Hub`}>
                  <div className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-white/15 text-xs font-bold ring-1 ring-white/60">{reel.teacher_logo_url ? <img src={reel.teacher_logo_url} alt="" className="h-full w-full object-cover"/> : (reel.teacher_name || "T").slice(0, 1)}</div>
                  <span className="min-w-0 truncate text-sm font-semibold text-white">{reel.teacher_name}</span></Link>
                  <button onClick={() => void follow(reel)} className="shrink-0 rounded-full border border-white/75 px-3 py-1 text-[11px] font-semibold">{followed.includes(reel.teacher_name) ? "Following" : "Follow"}</button>
                  <Link to={`/teacher/${creatorSlug(reel)}`} onClick={() => track(reel, "channel_click")} className="shrink-0 rounded-full border border-white/50 px-2 py-1 text-[11px] text-white/90">Channel ↗</Link>
                </div>
                <button onClick={() => setExpandedHeadline((idValue) => idValue === reel.id ? null : reel.id)} className={`${expandedHeadline === reel.id ? "" : "line-clamp-2"} text-left text-sm leading-snug text-white/95`}>{reel.title}{expandedHeadline === reel.id && reel.summary ? ` — ${reel.summary}` : ""}</button>
                <div className="flex min-w-0 items-center gap-2">
                  <a href={reel.source_url || reel.video_url} onClick={() => track(reel, "source_click")} target="_blank" rel="noreferrer" className="inline-flex max-w-[62%] shrink-0 items-center gap-1 truncate rounded-full border border-white/15 bg-black/35 px-2.5 py-1.5 text-[10px] text-white/95 backdrop-blur-md">Source: {reel.source_name || reel.teacher_name} ↗</a>
                  <div className="min-w-0 flex-1 overflow-hidden rounded-full border border-white/10 bg-black/35 px-2.5 py-1.5 backdrop-blur-md"><motion.div animate={{ x: ["0%", "-22%", "0%"] }} transition={{ duration: 8, ease: "linear", repeat: Infinity }} className="flex w-max items-center gap-1 text-[10px] text-white/85"><Music2 className="size-3 shrink-0"/><span>{reel.audio_title || reel.teacher_brand || "Original audio"}</span></motion.div></div>
                </div>
              </div>

              <AnimatePresence>{heartBurst && isActive && <motion.div initial={{ scale: 0.25, opacity: 0 }} animate={{ scale: [0.25, 1.2, 1], opacity: [0, 1, 1] }} exit={{ scale: 1.5, opacity: 0 }} transition={{ type: "spring", stiffness: 260, damping: 14 }} className="pointer-events-none absolute inset-0 z-30 grid place-items-center"><Heart className="h-24 w-24 fill-rose-500 text-rose-500 drop-shadow-2xl"/></motion.div>}</AnimatePresence>
            </div>
          </section>;
        })}
      </div>

      <div className="pointer-events-none absolute left-[calc(50%+225px)] top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-3 md:flex">
        <button disabled={active <= 0} onClick={() => goTo(active - 1)} aria-label="Previous reel" className="pointer-events-auto grid size-11 place-items-center rounded-full border border-white/15 bg-black/65 text-white shadow-xl backdrop-blur-md disabled:opacity-35"><ChevronUp className="size-5"/></button>
        <button disabled={active >= reels.length - 1} onClick={() => goTo(active + 1)} aria-label="Next reel" className="pointer-events-auto grid size-11 place-items-center rounded-full border border-white/15 bg-black/65 text-white shadow-xl backdrop-blur-md disabled:opacity-35"><ChevronDown className="size-5"/></button>
      </div>
    </div>

    <AnimatePresence>{commentOpen && current && <>
      <motion.button aria-label="Close comments" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setCommentOpen(false)} className="fixed inset-0 z-40 bg-black/55" />
      <motion.section initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", damping: 30, stiffness: 280 }} className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[76dvh] w-full max-w-[410px] flex-col rounded-t-3xl bg-white p-5 text-slate-950 shadow-2xl md:bottom-[6vh] md:rounded-3xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 md:hidden"/><div className="flex items-center justify-between"><div><h2 className="font-heading text-lg font-bold">Ask the teacher</h2><p className="text-xs text-slate-500">Questions and replies for this reel</p></div><button onClick={() => setCommentOpen(false)} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-slate-100"><X className="size-4"/></button></div>
        <div className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto">{current.comments.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No doubts yet. Ask the first question.</p>}{current.comments.map((item, index) => <article key={`${item.user_name}-${index}`} className="rounded-2xl bg-slate-50 p-3"><b className="text-xs">{item.user_name}</b><p className="mt-1 text-sm">{item.text}</p>{item.teacher_reply && <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 p-3"><span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800"><CheckCircle2 className="size-3.5"/>Verified Teacher Reply</span><p className="mt-1 text-sm text-emerald-950">{item.teacher_reply}</p></div>}</article>)}</div>
        <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3"><input value={comment} onChange={(event) => setComment(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void sendComment(); }} placeholder="Ask your exam doubt…" className="h-11 min-w-0 flex-1 rounded-full bg-slate-100 px-4 text-sm outline-none focus:ring-2 focus:ring-indigo-500"/><button onClick={() => void sendComment()} className="rounded-full bg-indigo-600 px-5 text-sm font-bold text-white">Send</button></div>
      </motion.section>
    </>}</AnimatePresence>
  </main>;
}

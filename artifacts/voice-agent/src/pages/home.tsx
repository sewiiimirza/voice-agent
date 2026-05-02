import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Mic, Loader2, Send, ExternalLink, Languages } from "lucide-react";
import {
  useGetOpenaiConversation,
  useCreateOpenaiConversation,
  getGetOpenaiConversationQueryKey,
  getListOpenaiConversationsQueryKey
} from "@workspace/api-client-react";
import { useVoiceRecorder, useVoiceStream } from "@workspace/integrations-openai-ai-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";

type StreamState = {
  activeRole: "user" | "assistant" | null;
  text: string;
};

export default function Home() {
  const { id } = useParams();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const convId = id ? parseInt(id, 10) : null;

  const [streamState, setStreamState] = useState<StreamState>({ activeRole: null, text: "" });
  const [textInput, setTextInput] = useState("");
  const [micError, setMicError] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [translating, setTranslating] = useState<Record<number, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleTranslate = useCallback(async (msgId: number, text: string) => {
    if (translations[msgId]) {
      setTranslations(prev => { const n = { ...prev }; delete n[msgId]; return n; });
      return;
    }
    setTranslating(prev => ({ ...prev, [msgId]: true }));
    try {
      const res = await fetch("/api/openai/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json() as { translation: string };
      setTranslations(prev => ({ ...prev, [msgId]: data.translation }));
    } finally {
      setTranslating(prev => { const n = { ...prev }; delete n[msgId]; return n; });
    }
  }, [translations]);

  const createMutation = useCreateOpenaiConversation({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getListOpenaiConversationsQueryKey() });
        setLocation(`/c/${data.id}`);
      }
    }
  });

  // Auto-create conversation if none selected
  useEffect(() => {
    if (!convId && !createMutation.isPending && !createMutation.isSuccess) {
      createMutation.mutate({
        data: { title: `Conversation ${format(new Date(), "MMM d, h:mm a")}` }
      });
    }
  }, [convId, createMutation]);

  const { data: conversation, isLoading: isConvLoading } = useGetOpenaiConversation(convId || 0, {
    query: { enabled: !!convId, queryKey: getGetOpenaiConversationQueryKey(convId || 0) }
  });

  const workletPath = `${import.meta.env.BASE_URL}audio-playback-worklet.js`;

  const { state: recordingState, startRecording, stopRecording } = useVoiceRecorder();

  const { streamVoiceResponse, streamTextVoiceResponse, playbackState } = useVoiceStream({
    workletPath,
    onUserTranscript: (text) => {
      setStreamState({ activeRole: "user", text });
    },
    onTranscript: (text, full) => {
      setStreamState({ activeRole: "assistant", text: full });
    },
    onComplete: () => {
      setStreamState({ activeRole: null, text: "" });
      if (convId) {
        queryClient.invalidateQueries({ queryKey: getGetOpenaiConversationQueryKey(convId) });
      }
    }
  });

  const handleMicTap = async () => {
    if (!convId) return;
    setMicError(null);

    if (recordingState === "recording") {
      try {
        const blob = await stopRecording();
        await streamVoiceResponse(`/api/openai/conversations/${convId}/voice-messages`, blob);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setMicError(msg);
      }
    } else {
      try {
        await startRecording();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const isPermission =
          msg.toLowerCase().includes("permission") ||
          msg.toLowerCase().includes("dismissed") ||
          msg.toLowerCase().includes("denied") ||
          msg.toLowerCase().includes("notallowed");
        if (isPermission) {
          setMicError("microphone_permission");
        } else {
          setMicError(msg);
        }
      }
    }
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convId || !textInput.trim()) return;

    const currentText = textInput;
    setTextInput("");
    setMicError(null);

    try {
      await streamTextVoiceResponse(
        `/api/openai/conversations/${convId}/text-voice-messages`,
        currentText
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setMicError(msg);
    }
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [conversation?.messages, streamState]);

  if (!convId || isConvLoading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-background min-h-screen relative">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const isListening = recordingState === "recording";
  const isSpeaking = playbackState === "playing";
  const isProcessing = playbackState === "buffering";

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-background relative px-4 py-8 overflow-hidden">
      
      {/* Background ambient glow */}
      <div className="absolute w-96 h-96 rounded-full bg-primary/8 blur-[120px] pointer-events-none top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.02)_0%,transparent_100%)] pointer-events-none" />

      {/* Main Area */}
      <div className="flex-1 flex flex-col items-center justify-center w-full max-w-3xl relative z-10">
        
        {/* Dynamic Orb */}
        <div className="relative flex items-center justify-center w-72 h-72 mb-12">
          {/* Outer glow ring */}
          <div 
            className="absolute w-72 h-72 rounded-full transition-all duration-500"
            style={{
              background: isListening ? 'radial-gradient(circle, rgba(20,200,255,0.5) 0%, rgba(20,20,60,0) 70%)' : 'radial-gradient(circle, rgba(120,80,255,0.4) 0%, rgba(20,20,60,0) 70%)',
              animation: 'orb-idle-glow 3s ease-in-out alternate infinite',
              transform: isListening ? 'scale(1.2)' : 'scale(1)'
            }}
          />

          {/* Ripple rings (when listening) */}
          {isListening && <>
            <div className="absolute w-40 h-40 rounded-full border-2 border-primary/40"
              style={{ animation: 'ripple-expand 1.5s ease-out infinite' }} />
            <div className="absolute w-40 h-40 rounded-full border-2 border-primary/30"
              style={{ animation: 'ripple-expand 1.5s ease-out 0.5s infinite' }} />
          </>}

          {/* Processing ring */}
          {isProcessing && (
            <div className="absolute w-48 h-48 rounded-full border border-primary/50 animate-ping opacity-20" />
          )}

          {/* Rotating aurora halo */}
          <div 
            className="absolute w-56 h-56 rounded-full border-4 border-transparent"
            style={{
              backgroundClip: 'padding-box',
              animation: isListening ? 'aurora-spin-fast 2s linear infinite' : 'aurora-spin 8s linear infinite',
            }}
          >
            <div className="absolute inset-[-4px] rounded-full opacity-80 mix-blend-screen"
              style={{
                background: isSpeaking ? 'conic-gradient(from 0deg, #20c997, #10b981, #20c997)' : 'conic-gradient(from 0deg, #9333ea, #3b82f6, #06b6d4, #10b981, #9333ea)',
                filter: 'blur(12px)',
                zIndex: -1,
                transition: 'background 1s ease'
              }}
            />
          </div>

          {/* Glass sphere main button */}
          <button
            onClick={handleMicTap}
            className="relative z-10 w-40 h-40 rounded-full flex items-center justify-center transition-all duration-300"
            style={{
              background: 'radial-gradient(circle at 35% 35%, rgba(255,255,255,0.35) 0%, rgba(120,80,255,0.6) 40%, rgba(20,20,60,0.9) 100%)',
              boxShadow: isListening 
                ? 'inset 0 2px 8px rgba(255,255,255,0.4), 0 0 60px rgba(20,200,255,0.8), 0 0 100px rgba(20,200,255,0.4)' 
                : 'inset 0 2px 8px rgba(255,255,255,0.3), 0 0 40px rgba(120,80,255,0.6), 0 0 80px rgba(80,120,255,0.3)'
            }}
          >
            <div className="absolute top-[25%] left-[30%] w-8 h-5 rounded-full bg-white/40 blur-sm pointer-events-none" />
            
            {isSpeaking ? (
              <div className="flex items-center gap-1 h-8 z-10">
                {[0,1,2,3,4].map(i => (
                  <div key={i} className="w-1 h-full rounded-full bg-white origin-bottom"
                    style={{ animation: `wave-bar 0.8s ease-in-out ${i * 0.12}s infinite` }} />
                ))}
              </div>
            ) : isProcessing ? (
               <div className="flex items-center gap-1 h-8 z-10">
                {[0,1,2].map(i => (
                  <div key={i} className="w-2 h-2 rounded-full bg-white opacity-80"
                    style={{ animation: `wave-bar 1s ease-in-out ${i * 0.2}s infinite` }} />
                ))}
              </div>
            ) : (
              <Mic className="w-10 h-10 text-white z-10" />
            )}
          </button>
        </div>

        {/* Live Status Text */}
        <div className="mb-8 text-center flex flex-col items-center gap-2">
          <p className={`text-xs font-light tracking-[0.3em] uppercase h-5 transition-colors duration-300 ${isListening ? 'text-cyan-400' : isSpeaking ? 'text-green-400' : 'text-white/50'}`}>
            {micError ? "" : isListening ? "Listening..." : isSpeaking ? "Speaking..." : isProcessing ? "Processing..." : "Tap to speak"}
          </p>
          {micError === "microphone_permission" && (
            <div className="flex flex-col items-center gap-2 px-4 py-3 rounded-xl bg-destructive/10 border border-destructive/30 text-sm max-w-sm">
              <p className="text-destructive font-medium">Microphone access was blocked</p>
              <p className="text-muted-foreground text-xs text-center">
                The preview pane restricts mic access. Open the app directly in your browser to use voice.
              </p>
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-primary hover:underline text-xs font-medium"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in new tab
              </a>
            </div>
          )}
          {micError && micError !== "microphone_permission" && (
            <p className="text-destructive text-xs max-w-xs text-center">{micError}</p>
          )}
        </div>

        {/* Transcript / History Area */}
        <ScrollArea className="flex-1 w-full rounded-xl bg-transparent relative" ref={scrollRef}>
          <div className="flex flex-col gap-4 p-4 pb-20">
            {conversation?.messages?.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
                style={{ animation: `${msg.role === 'user' ? 'bubble-in-right' : 'bubble-in-left'} 0.3s cubic-bezier(0.34,1.56,0.64,1) both` }}
              >
                {/* Avatar dot */}
                <div className={`flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold mt-1 ${
                  msg.role === 'user'
                    ? 'bg-gradient-to-br from-violet-500 to-purple-700 text-white shadow-lg shadow-purple-900/40'
                    : 'bg-gradient-to-br from-cyan-400 to-teal-600 text-white shadow-lg shadow-cyan-900/40'
                }`}>
                  {msg.role === 'user' ? 'U' : 'AI'}
                </div>

                <div className={`max-w-[78%] flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                  {/* Bubble */}
                  <div
                    className={`relative rounded-2xl px-5 py-3.5 backdrop-blur-xl border transition-all duration-200 group ${
                      msg.role === 'user'
                        ? 'rounded-tr-sm border-purple-500/25'
                        : 'rounded-tl-sm border-cyan-400/20'
                    }`}
                    style={msg.role === 'user' ? {
                      background: 'linear-gradient(135deg, rgba(139,92,246,0.22) 0%, rgba(109,40,217,0.28) 100%)',
                      boxShadow: '0 4px 24px rgba(139,92,246,0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
                    } : {
                      background: 'linear-gradient(135deg, rgba(34,211,238,0.10) 0%, rgba(20,184,166,0.15) 100%)',
                      boxShadow: '0 4px 24px rgba(34,211,238,0.12), inset 0 1px 0 rgba(255,255,255,0.06)',
                    }}
                  >
                    {/* Subtle top highlight line */}
                    <div className={`absolute top-0 left-4 right-4 h-px rounded-full ${
                      msg.role === 'user' ? 'bg-purple-300/20' : 'bg-cyan-300/15'
                    }`} />

                    <p className="text-sm leading-relaxed whitespace-pre-wrap text-white/90" dir="auto">{msg.content}</p>

                    {/* Translation panel */}
                    {translations[msg.id] && (
                      <div className={`mt-3 pt-2.5 border-t flex flex-col gap-1 ${
                        msg.role === 'user' ? 'border-purple-400/20' : 'border-cyan-400/15'
                      }`}>
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <Languages className="w-3 h-3 text-white/35" />
                          <span className="text-[10px] uppercase tracking-widest text-white/35 font-medium">Translation</span>
                        </div>
                        <p className="text-sm leading-relaxed whitespace-pre-wrap text-white/65 italic" dir="auto">{translations[msg.id]}</p>
                      </div>
                    )}

                    {/* Translate button */}
                    <button
                      onClick={() => handleTranslate(msg.id, msg.content)}
                      className={`mt-2.5 flex items-center gap-1.5 text-[11px] font-medium transition-all duration-200 ${
                        translations[msg.id]
                          ? 'text-white/45 hover:text-white/70'
                          : 'text-white/25 hover:text-white/55'
                      }`}
                    >
                      {translating[msg.id]
                        ? <Loader2 className="w-3 h-3 animate-spin" />
                        : <Languages className="w-3 h-3" />
                      }
                      <span>{translating[msg.id] ? 'Translating...' : translations[msg.id] ? 'Hide translation' : 'Translate'}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
            
            {/* Live Streaming Transcript */}
            {streamState.activeRole && (
              <div className={`flex gap-2.5 ${streamState.activeRole === 'user' ? 'flex-row-reverse' : 'flex-row'} animate-in fade-in slide-in-from-bottom-2`}>
                <div className={`flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold mt-1 ${
                  streamState.activeRole === 'user'
                    ? 'bg-gradient-to-br from-violet-500 to-purple-700 shadow-lg shadow-purple-900/40'
                    : 'bg-gradient-to-br from-cyan-400 to-teal-600 shadow-lg shadow-cyan-900/40'
                } text-white`}>
                  {streamState.activeRole === 'user' ? 'U' : 'AI'}
                </div>
                <div
                  className={`max-w-[78%] relative rounded-2xl px-5 py-3.5 backdrop-blur-xl border ${
                    streamState.activeRole === 'user'
                      ? 'rounded-tr-sm border-purple-500/25'
                      : 'rounded-tl-sm border-cyan-400/20'
                  }`}
                  style={streamState.activeRole === 'user' ? {
                    background: 'linear-gradient(135deg, rgba(139,92,246,0.22) 0%, rgba(109,40,217,0.28) 100%)',
                    boxShadow: '0 4px 24px rgba(139,92,246,0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
                  } : {
                    background: 'linear-gradient(135deg, rgba(34,211,238,0.10) 0%, rgba(20,184,166,0.15) 100%)',
                    boxShadow: '0 4px 24px rgba(34,211,238,0.12), inset 0 1px 0 rgba(255,255,255,0.06)',
                  }}
                >
                  <div className={`absolute top-0 left-4 right-4 h-px rounded-full ${
                    streamState.activeRole === 'user' ? 'bg-purple-300/20' : 'bg-cyan-300/15'
                  }`} />
                  <p className="text-sm leading-relaxed whitespace-pre-wrap text-white/90">
                    {streamState.text}
                    <span className="inline-block w-1 h-4 ml-1 rounded-sm bg-white/60 animate-pulse align-middle" />
                  </p>
                </div>
              </div>
            )}
            {conversation?.messages?.length === 0 && !streamState.activeRole && (
              <div className="h-full flex items-center justify-center text-white/30 mt-10">
                <p className="text-sm font-light">No messages yet. Start speaking or typing.</p>
              </div>
            )}
          </div>
        </ScrollArea>

        {/* Text Input Fallback */}
        <div className="absolute bottom-0 left-0 right-0 w-full mt-6 bg-gradient-to-t from-background via-background/90 to-transparent pt-10 pb-4">
          <form onSubmit={handleTextSubmit} className="relative flex items-center w-full">
            <Input
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Or type your message..."
              className="pr-12 h-14 bg-white/5 backdrop-blur-md border border-white/10 focus-visible:ring-0 focus-visible:border-primary/50 rounded-full px-6 text-white placeholder:text-white/30 shadow-lg"
              disabled={isListening || isSpeaking || isProcessing}
            />
            <Button 
              type="submit" 
              size="icon" 
              variant="ghost" 
              className={`absolute right-2 rounded-full transition-colors ${textInput.trim() ? 'text-primary hover:text-primary hover:bg-primary/10' : 'text-white/20'}`}
              disabled={!textInput.trim() || isListening || isSpeaking || isProcessing}
            >
              <Send className="w-5 h-5" />
            </Button>
          </form>
        </div>

      </div>
    </div>
  );
}

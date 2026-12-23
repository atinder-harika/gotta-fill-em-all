"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Menu, X, BookOpen, Settings, Plus, Send, Mic, MessageSquare, Upload } from "lucide-react"
import { PokedexTab } from "@/components/pokedex-tab"
import { SettingsTab } from "@/components/settings-tab"
import { BattleArena } from "@/components/battle-arena"
import { PokedexScanner } from "@/components/pokedex-scanner"
import { useGame } from "@/context/game-context"

export interface ChatMessage {
  id: string
  text: string
  sender: "ashly" | "user"
  isImportant?: boolean
}

export type GameMode = "landing" | "chat" | "voice" | "upload"

export function GameLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuTab, setMenuTab] = useState<"pokedex" | "settings">("pokedex")
  const [activeMode, setActiveMode] = useState<GameMode>("landing")
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputValue, setInputValue] = useState("")
  const [isListening, setIsListening] = useState(false)
  const [hasInteracted, setHasInteracted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [conversationHistory, setConversationHistory] = useState<Array<{ role: string; content: string }>>([])
  const [voiceBubbleText, setVoiceBubbleText] = useState("")
  const [showScanner, setShowScanner] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [pageContext, setPageContext] = useState<any>(null)
  const [typewriterText, setTypewriterText] = useState("")
  const [isTypewriting, setIsTypewriting] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)
  const recognitionRef = useRef<any>(null)
  const typewriterTimeoutRef = useRef<NodeJS.Timeout>(undefined)
  const { xp, level, addXp, accent } = useGame()

  // Save scanned page to RAG database
  const savePageToRAG = useCallback(async (pageData: any) => {
    try {
      console.log('[Game] Saving page context to RAG...')
      
      // Format page data as searchable text
      const pageText = `
Page Title: ${pageData.title}
URL: ${pageData.url}

Form Fields:
${pageData.fields.map((f: any) => 
  `- ${f.label || f.placeholder || f.name || 'Unnamed'} (${f.type}${f.required ? ', required' : ''})`
).join('\n')}

Full Field Details:
${pageData.fields.map((f: any) => 
  `Field: ${f.label || f.placeholder || f.name}
  Type: ${f.type}
  Name: ${f.name}
  ID: ${f.id}
  Required: ${f.required}
  Placeholder: ${f.placeholder}
`).join('\n')}
`.trim()

      const response = await fetch('/api/rag', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: pageText,
          filename: `${pageData.title} - Scanned Form`,
          tags: ['scanned-page', 'form']
        })
      })
      
      if (response.ok) {
        console.log('[Game] Page saved to RAG successfully')
      } else {
        console.error('[Game] Failed to save page to RAG:', await response.text())
      }
    } catch (error) {
      console.error('[Game] Error saving page to RAG:', error)
    }
  }, [])

  // Listen for extension messages (FIELD_FILLED events and voice recording results)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      console.log('[Game] Received message:', event.data)
      
      // Accept messages from extension iframe parent
      if (event.data?.type === "FIELD_FILLED") {
        console.log('[Game] Field filled event:', event.data)
        addXp(10)
        const audio = new Audio("/sounds/coin.mp3")
        audio.play().catch(() => {})
      }
      
      // Voice recording events from panel.js
      if (event.data?.type === "RECORDING_STARTED") {
        setIsRecording(true)
      }
      
      if (event.data?.type === "RECORDING_RESULT") {
        const transcript = event.data.transcript
        console.log('[Game] Got transcript:', transcript)
        
        // Show transcript in voice bubble immediately
        setVoiceBubbleText(transcript)
        
        // Add user message to chat history with quotes
        const userMsg: ChatMessage = { 
          id: crypto.randomUUID(), 
          text: `"${transcript}"`, 
          sender: "user" 
        }
        setMessages((prev) => [...prev, userMsg])
        
        // Update history and send to API
        const newHistory = [...conversationHistory, { role: "user", content: transcript }]
        setConversationHistory(newHistory)
        handleChatAPI(transcript, newHistory, true)
        
        setIsRecording(false)
      }
      
      if (event.data?.type === "RECORDING_ERROR") {
        console.log('[Game] Recording error:', event.data.error)
        setIsRecording(false)
        
        let errorText = "Oops! I couldn't hear that clearly. Try again?"
        
        if (event.data.error === 'not-allowed') {
          errorText = "🎤 Microphone access blocked! Please click 'Allow' when Chrome asks for permission."
        } else if (event.data.error === 'no-speech') {
          errorText = "I didn't hear anything. Try speaking louder?"
        }
        
        const errorMsg: ChatMessage = {
          id: crypto.randomUUID(),
          text: errorText,
          sender: "ashly",
        }
        setMessages((prev) => [...prev, errorMsg])
      }
      
      if (event.data?.type === "RECORDING_ENDED") {
        setIsRecording(false)
      }
      
      // Store page context when scan completes
      if (event.data?.type === "PAGE_DATA") {
        console.log('[Game] Received page data:', event.data.data)
        setPageContext(event.data.data)
        
        // Save to RAG database
        savePageToRAG(event.data.data).then(() => {
          // Update confirmation message with actual field count after save
          const fieldCount = event.data.data?.fields?.length || 0
          const confirmMsg = `I scanned the page and found ${fieldCount} form fields. Saved to my memory.`
          
          if (activeMode === "chat") {
            const newMessage: ChatMessage = {
              id: `ashly-${Date.now()}`,
              text: confirmMsg,
              sender: "ashly"
            }
            setMessages(prev => [...prev, newMessage])
          } else {
            playVoiceResponse(confirmMsg)
          }
        })
      }
    }
    
    window.addEventListener("message", handleMessage)
    return () => window.removeEventListener("message", handleMessage)
  }, [addXp, conversationHistory, activeMode, savePageToRAG])


  // Helper function to send message to extension
  const sendToExtension = (type: string, data: any) => {
    // Post message to parent (extension panel)
    window.parent.postMessage({ type, ...data }, '*')
  }

  // Scan current page for forms
  const scanCurrentPage = () => {
    console.log('[Game] Requesting page scan...')
    setIsScanning(true)
    sendToExtension('SCAN_PAGE', {})
    
    // Reset scanning animation after 2s (confirmation comes from PAGE_DATA event)
    setTimeout(() => {
      setIsScanning(false)
    }, 2000)
  }

  // Sync activeMode with hasInteracted
  useEffect(() => {
    if (activeMode === "chat") {
      setHasInteracted(true)
    } else {
      setHasInteracted(false)
    }
  }, [activeMode])

  // Initial greeting on mount
  useEffect(() => {
    const greetingText = "Hello fellow trainer! Ready to fill 'em all?"
    setVoiceBubbleText(greetingText)
    playVoiceResponse(greetingText)
    
    // Clear bubble after 8 seconds
    const timer = setTimeout(() => setVoiceBubbleText(""), 8000)
    return () => {
      clearTimeout(timer)
      if (typewriterTimeoutRef.current) {
        clearTimeout(typewriterTimeoutRef.current)
      }
    }
  }, [])

  // Persist active mode
  useEffect(() => {
    const saved = localStorage.getItem("activeMode")
    if (saved && saved !== "landing") {
      setActiveMode(saved as GameMode)
    }
  }, [])

  useEffect(() => {
    localStorage.setItem("activeMode", activeMode)
  }, [activeMode])

  // Listen for extension messages
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === "FIELD_FILLED") {
        addXp(10)
        const audio = new Audio("/sounds/coin.mp3")
        audio.play().catch(() => {})
      }
    }
    window.addEventListener("message", handleMessage)
    return () => window.removeEventListener("message", handleMessage)
  }, [addXp])

  // Auto-scroll chat (includes delay for typewriter)
  useEffect(() => {
    if (!chatRef.current) return
    
    const scrollToBottom = () => {
      if (chatRef.current) {
        chatRef.current.scrollTop = chatRef.current.scrollHeight
      }
    }
    scrollToBottom()
    
    // If typewriting, keep scrolling during animation
    if (isTypewriting) {
      const scrollInterval = setInterval(scrollToBottom, 50)
      return () => clearInterval(scrollInterval)
    }
  }, [messages, isTypewriting])

  const handleSend = async () => {
    if (!inputValue.trim() || isLoading) return
    
    if (!hasInteracted) setHasInteracted(true)
    
    const userMsg: ChatMessage = { id: crypto.randomUUID(), text: inputValue, sender: "user" }
    setMessages((prev) => [...prev, userMsg])
    
    // Update conversation history
    const newHistory = [...conversationHistory, { role: "user", content: inputValue }]
    setConversationHistory(newHistory)
    
    const currentInput = inputValue
    setInputValue("")
    setIsLoading(true)

    try {
      // Call the chat API
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: currentInput,
          history: newHistory.slice(-10), // Keep last 10 messages for context
        }),
      })

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`)
      }

      const data = await response.json()
      
      if (data.status === "success") {
        const ashlyResponse = data.data.response
        
        // Check if response contains field data (FIELD: and VALUE: pattern)
        const fieldMatch = ashlyResponse.match(/FIELD:\s*(.+?)\nVALUE:\s*(.+?)(\n|$)/s)
        const isImportant = fieldMatch !== null
        
        // Create message with empty text initially for typewriter
        const ashlyMsgId = crypto.randomUUID()
        const ashlyMsg: ChatMessage = {
          id: ashlyMsgId,
          text: "",
          sender: "ashly",
          isImportant,
        }
        
        setMessages((prev) => [...prev, ashlyMsg])
        
        // Update conversation history with Ashly's response
        setConversationHistory((prev) => [...prev, { role: "assistant", content: ashlyResponse }])
        
        // Typewriter effect
        setIsTypewriting(true)
        let charIndex = 0
        const typeNextChar = () => {
          if (charIndex < ashlyResponse.length) {
            setMessages((prev) => 
              prev.map(msg => 
                msg.id === ashlyMsgId 
                  ? { ...msg, text: ashlyResponse.slice(0, charIndex + 1) }
                  : msg
              )
            )
            charIndex++
            typewriterTimeoutRef.current = setTimeout(typeNextChar, 20)
          } else {
            setIsTypewriting(false)
          }
        }
        typeNextChar()
        
        // No voice playback for text input - chat mode only
      } else {
        throw new Error(data.error?.message || "Chat API returned an error")
      }
    } catch (error) {
      console.error("Chat API error:", error)
      const errorMsg: ChatMessage = {
        id: crypto.randomUUID(),
        text: "Oops! I'm having trouble connecting. Let me try again in a moment!",
        sender: "ashly",
      }
      setMessages((prev) => [...prev, errorMsg])
    } finally {
      setIsLoading(false)
    }
  }

  const playVoiceResponse = async (text: string) => {
    try {
      const response = await fetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.slice(0, 500), // Limit to first 500 chars for speed
          accent,
        }),
      })

      if (response.ok) {
        const audioBlob = await response.blob()
        const audioUrl = URL.createObjectURL(audioBlob)
        const audio = new Audio(audioUrl)
        audio.play().catch(() => {
          console.log("Audio playback failed (user interaction may be required)")
        })
      }
    } catch (error) {
      console.error("Voice API error:", error)
    }
  }

  const toggleRecording = async () => {
    if (isRecording) {
      // Stop recording via extension bridge
      sendToExtension('STOP_RECORDING', {})
      return
    }
    
    // Start recording via extension bridge
    console.log('[Game] Requesting recording start from extension...')
    sendToExtension('START_RECORDING', {})
  }
  
  const handleChatAPI = async (message: string, history: Array<{ role: string; content: string }>, playVoice: boolean = false) => {
    setIsLoading(true)
    
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          history: history.slice(-10),
          pageContext,
        }),
      })
      
      if (!response.ok) throw new Error(`API error: ${response.status}`)
      
      const data = await response.json()
      
    console.log('[Game] Sending to API with pageContext:', pageContext)
    
      if (data.status === "success") {
        const ashlyResponse = data.data.response
        
        // Check if response contains field data (FIELD: and VALUE: pattern)
        const fieldMatch = ashlyResponse.match(/FIELD:\s*(.+?)\nVALUE:\s*(.+?)(\n|$)/s)
        const isImportant = fieldMatch !== null
        
        // Voice mode: add quotes, no typewriter for voice
        const displayText = playVoice ? `"${ashlyResponse}"` : ashlyResponse
        
        const ashlyMsgId = crypto.randomUUID()
        const ashlyMsg: ChatMessage = {
          id: ashlyMsgId,
          text: playVoice ? displayText : "",
          sender: "ashly",
          isImportant,
        }
        
        setMessages((prev) => [...prev, ashlyMsg])
        setConversationHistory((prev) => [...prev, { role: "assistant", content: ashlyResponse }])
        
        // Play voice and show in bubble (only for voice mode)
        if (playVoice) {
          playVoiceResponse(ashlyResponse)
          setVoiceBubbleText(ashlyResponse)
        } else {
          // Typewriter effect for text mode
          setIsTypewriting(true)
          let charIndex = 0
          const typeNextChar = () => {
            if (charIndex < ashlyResponse.length) {
              setMessages((prev) => 
                prev.map(msg => 
                  msg.id === ashlyMsgId 
                    ? { ...msg, text: ashlyResponse.slice(0, charIndex + 1) }
                    : msg
                )
              )
              charIndex++
              typewriterTimeoutRef.current = setTimeout(typeNextChar, 20)
            } else {
              setIsTypewriting(false)
            }
          }
          typeNextChar()
        }
      } else {
        throw new Error(data.error?.message || "Chat API returned an error")
      }
    } catch (error) {
      console.error("Chat API error:", error)
      const errorMsg: ChatMessage = {
        id: crypto.randomUUID(),
        text: "Oops! I'm having trouble connecting. Let me try again in a moment!",
        sender: "ashly",
      }
      setMessages((prev) => [...prev, errorMsg])
    } finally {
      setIsLoading(false)
    }
  }

  // Get latest Ashly message for voice bubble
  const latestAshlyMessage = [...messages].reverse().find((m) => m.sender === "ashly")

  // XP Progress calculation
  const getProgress = () => {
    if (xp >= 100) return 100
    if (xp >= 50) return ((xp - 50) / 50) * 100
    return (xp / 50) * 100
  }

  const getNextMilestone = () => {
    if (xp >= 100) return "MAX"
    if (xp >= 50) return "100"
    return "50"
  }

  return (
    <div className="relative w-full max-w-[420px] mx-auto h-screen overflow-hidden">
      {/* Single Scrolling Background - scenery.png */}
      <motion.div 
        className="absolute inset-0 w-full h-full cursor-pointer"
        onClick={() => hasInteracted && setActiveMode("landing")}
      >
        <motion.div
          className="absolute w-full h-[200vh] pixel-art"
          style={{ 
            backgroundImage: `url('/images/scenery.png')`,
            backgroundSize: "100% auto",
            backgroundRepeat: "no-repeat",
            backgroundPosition: "top center",
            left: 0,
            right: 0,
          }}
          animate={{ 
            y: hasInteracted ? "-22.2%" : "0%"
          }}
          transition={{ duration: 0.8, ease: "easeInOut" }}
        />
      </motion.div>

      {/* Characters Container - Moves with parallax */}
      <motion.div 
        className="absolute left-0 right-0 z-10 flex items-end justify-center"
        style={{ bottom: "10%" }}
        animate={{ 
          bottom: hasInteracted ? "48%" : "10%",
        }}
        transition={{ duration: 0.8, ease: "easeInOut" }}
      >
        {/* Ashly - Large (Trainer) */}
        <motion.div
          className="relative"
          animate={{ y: [0, -4, 0] }}
          transition={{ duration: 2.5, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
        >
          {/* Voice Bubble - Appears on right side for voice mode only */}
          <AnimatePresence>
            {voiceBubbleText && activeMode === "voice" && (
              <motion.div
                initial={{ opacity: 0, scale: 0.8, x: 20 }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                exit={{ opacity: 0, scale: 0.8, x: 20 }}
                className="absolute -right-[140px] -top-[20px] w-[150px] z-30"
              >
                <div className="relative">
                  <img
                    src="/images/voice-bubble.png"
                    alt=""
                    className="w-full h-auto pixel-art"
                  />
                  <div className="absolute inset-0 flex items-center justify-center p-3 pb-5">
                    <p className="text-[8px] font-mono text-gray-800 leading-tight text-center font-bold">
                      {voiceBubbleText.slice(0, 60)}...
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          
          <img
            src="/images/ashly.png"
            alt="Ashly the Trainer"
            className="w-[220px] h-auto pixel-art"
            style={{
              filter: "drop-shadow(2px 0 0 #000) drop-shadow(-2px 0 0 #000) drop-shadow(0 2px 0 #000) drop-shadow(0 -2px 0 #000)"
            }}
          />
        </motion.div>

        {/* Pikaboo - Small (Pet) */}
        <motion.div
          className="relative -ml-4"
          animate={{ y: [0, -6, 0] }}
          transition={{ duration: 1.8, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut", delay: 0.3 }}
        >
          <img
            src="/images/pikaboo.png"
            alt="Pik-A-Boo"
            className="w-[120px] h-auto pixel-art"
            style={{
              filter: "drop-shadow(2px 0 0 #000) drop-shadow(-2px 0 0 #000) drop-shadow(0 2px 0 #000) drop-shadow(0 -2px 0 #000)"
            }}
          />
        </motion.div>
      </motion.div>

      {/* Chat Area - No background, uses scenery.png */}
      <AnimatePresence>
        {hasInteracted && activeMode === "chat" && (
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: "0%" }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.8, ease: "easeInOut" }}
            className="absolute bottom-[72px] left-0 right-0 h-[40%] z-10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button - Above everything */}
            <button
              onClick={() => setActiveMode("landing")}
              className="nes-btn is-error !p-1 !m-0"
              style={{ position: 'absolute', top: '12px', right: '12px', zIndex: 999 }}
              aria-label="Close chat"
            >
              <X className="w-4 h-4" />
            </button>
            
            {/* Chat messages overlay */}
            <div
              ref={chatRef}
              className="absolute inset-0 overflow-y-auto px-4 py-12 pb-3 nes-scrollbar"
            >
              <div className="space-y-3">
                {messages.map((msg) => {
                  // Parse field data from Ashly's message
                  const fieldMatch = msg.sender === "ashly" ? msg.text.match(/FIELD:\s*(.+?)\nVALUE:\s*(.+?)(\n|$)/s) : null
                  const fieldName = fieldMatch ? fieldMatch[1].trim() : null
                  const fieldValue = fieldMatch ? fieldMatch[2].trim() : null

                  return (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div className="flex flex-col gap-2 max-w-[85%]">
                        {msg.sender === "ashly" ? (
                          <div className="nes-balloon from-left">
                            <p className="text-[10px] font-mono leading-relaxed break-words whitespace-pre-wrap">{msg.text}</p>
                          </div>
                        ) : (
                          <div className="nes-container is-dark is-rounded !p-2 !border-2">
                            <p className="text-[10px] font-mono leading-relaxed break-words">{msg.text}</p>
                          </div>
                        )}
                        
                        {/* Copy & Fill Button */}
                        {fieldName && fieldValue && (
                          <button
                            onClick={() => {
                              // Copy to clipboard
                              navigator.clipboard.writeText(fieldValue)
                              
                              // Highlight field in extension
                              sendToExtension('HIGHLIGHT_FIELD', {
                                fieldName: fieldName,
                                fieldValue: fieldValue
                              })
                              
                              // Add XP
                              addXp(10)
                            }}
                            className="nes-btn is-success !text-[8px] !py-1 !px-2 self-start"
                          >
                            📋 Copy & Fill
                          </button>
                        )}
                      </div>
                    </motion.div>
                  )
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ====== FLOATING NES HUD ELEMENTS ====== */}
      
      {/* Top Left - Menu Button (Floating) */}
      <motion.button
        onClick={() => setMenuOpen(true)}
        className="absolute top-4 left-4 z-30 nes-btn animate-float-slow"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        aria-label="Open menu"
      >
        <Menu className="w-4 h-4" />
      </motion.button>

      {/* Top Center - XP Bar (Floating) */}
      <motion.div 
        className="absolute top-4 left-1/2 -translate-x-1/2 z-30 animate-float-slow"
        style={{ animationDelay: "0.5s" }}
      >
        <div className="nes-container is-rounded !p-2 !border-2 bg-[#212529] min-w-[180px] nes-shadow">
          <div className="flex items-center justify-between mb-1">
            <span 
              className="text-xs font-mono text-[#f7d51d] font-bold"
              style={{ textShadow: "-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000" }}
            >
              LVL {level}
            </span>
            <span 
              className="text-xs font-mono text-white"
              style={{ textShadow: "-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000" }}
            >
              {xp}/{getNextMilestone()}
            </span>
          </div>
          <div className="relative h-3 bg-[#212529] border-2 border-white overflow-hidden">
            <motion.div
              className="absolute inset-y-0 left-0 bg-[#f7d51d]"
              initial={{ width: 0 }}
              animate={{ width: `${getProgress()}%` }}
              transition={{ duration: 0.5, ease: "easeOut" }}
            />
          </div>
        </div>
      </motion.div>

      {/* ====== BOTTOM FLOATING CONTROLS ====== */}
      <div className="absolute bottom-4 left-0 right-0 z-30 px-4">
        <div className="flex items-center justify-center gap-3">
          {/* Scan Page Button - Analyze current webpage */}
          <motion.button
            onClick={scanCurrentPage}
            className={`nes-btn ${isScanning ? 'is-success' : 'is-primary'} animate-float`}
            style={{ animationDelay: "0s" }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            aria-label="Scan current page"
            disabled={isScanning}
          >
            {isScanning ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            )}
          </motion.button>
          
          {/* Plus Button - Upload Document */}
          <motion.button
            onClick={() => setShowScanner(true)}
            className="nes-btn is-warning animate-float"
            style={{ animationDelay: "0.2s" }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            aria-label="Upload document"
          >
            <Plus className="w-5 h-5" />
          </motion.button>

          {/* Chat Input - Chat Mode */}
          <motion.div 
            onClick={() => activeMode !== "chat" && setActiveMode("chat")}
            className={`cursor-pointer animate-float-slow`}
            style={{ animationDelay: "0.4s" }}
            layout
            animate={{
              width: activeMode === "chat" ? "240px" : "auto",
            }}
            transition={{ duration: 0.4, ease: "easeInOut" }}
          >
            <AnimatePresence mode="wait">
              {activeMode === "chat" ? (
                <motion.div 
                  key="textarea"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2, delay: 0.2 }}
                  className="relative w-full"
                >
                  <textarea
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault()
                        handleSend()
                      }
                    }}
                    placeholder={isLoading ? "Ashly is thinking..." : "Ask Ashly..."}
                    disabled={isLoading}
                    className="nes-input is-dark w-full !py-2 !pr-12 !pl-3 !text-[10px] !border-2 resize-none disabled:opacity-50"
                    rows={2}
                    autoFocus
                  />
                  <button
                    onClick={handleSend}
                    disabled={isLoading || !inputValue.trim()}
                    className="nes-btn is-success !p-1 !m-0 disabled:opacity-50"
                    style={{ position: 'absolute', right: '25px', top: '50%', transform: 'translateY(-50%)' }}
                    aria-label="Send message"
                  >
                    {isLoading ? (
                      <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Send className="w-3 h-3" />
                    )}
                  </button>
                </motion.div>
              ) : (
                <motion.button
                  key="button"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="nes-btn"
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  aria-label="Open chat"
                >
                  <MessageSquare className="w-5 h-5" />
                </motion.button>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Mic Button - Voice Recording with Melody Bars */}
          <motion.div
            onClick={toggleRecording}
            className="cursor-pointer"
            layout
            animate={{
              width: isRecording ? "240px" : "auto",
            }}
            transition={{ duration: 0.4, ease: "easeInOut" }}
          >
            <AnimatePresence mode="wait">
              {isRecording ? (
                <motion.div
                  key="melody-bars"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2, delay: 0.2 }}
                  className="nes-btn is-error w-full h-[52px] px-3"
                  style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                >
                  {[...Array(10)].map((_, i) => (
                    <motion.div
                      key={i}
                      className="bg-white rounded-full"
                      style={{ width: '6px' }}
                      animate={{
                        height: ["8px", "28px", "8px"],
                      }}
                      transition={{
                        duration: 0.6,
                        repeat: Infinity,
                        delay: i * 0.1,
                        ease: "easeInOut",
                      }}
                    />
                  ))}
                </motion.div>
              ) : (
                <motion.button
                  key="mic-button"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="nes-btn animate-float"
                  style={{ animationDelay: "0.6s" }}
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  aria-label="Start voice recording"
                >
                  <Mic className="w-5 h-5" />
                </motion.button>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </div>

      {/* ====== MENU SIDEBAR ====== */}
      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div
              className="fixed inset-0 bg-black/60 z-40"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMenuOpen(false)}
            />
            <motion.div
              className="fixed top-0 left-0 right-0 bottom-0 z-50 flex items-center justify-center p-5"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
            >
              <div className="w-full h-full flex flex-col nes-container !p-0 !border-4">
                {/* Menu Header */}
                <div className="flex items-center justify-between p-3 bg-[#212529] border-b-4 border-[#212529]">
                  <h2 className="text-xs font-mono font-bold text-[#f7d51d]">MENU</h2>
                  <button
                    onClick={() => setMenuOpen(false)}
                    className="nes-btn !p-1 !m-0"
                    aria-label="Close menu"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Menu Tabs */}
                <div className="flex border-b-4 border-[#212529]">
                  <button
                    onClick={() => setMenuTab("pokedex")}
                    className={`flex-1 flex items-center justify-center gap-2 py-3 font-mono text-xs transition-colors ${
                      menuTab === "pokedex"
                        ? "bg-[#f7d51d] text-[#212529]"
                        : "bg-[#f8f9fa] text-[#212529] hover:bg-[#e0e0e0]"
                    }`}
                  >
                    <BookOpen className="w-4 h-4" />
                    Pokedex
                  </button>
                  <button
                    onClick={() => setMenuTab("settings")}
                    className={`flex-1 flex items-center justify-center gap-2 py-3 font-mono text-xs transition-colors ${
                      menuTab === "settings"
                        ? "bg-[#f7d51d] text-[#212529]"
                        : "bg-[#f8f9fa] text-[#212529] hover:bg-[#e0e0e0]"
                    }`}
                  >
                    <Settings className="w-4 h-4" />
                    Settings
                  </button>
                </div>

              {/* Menu Content */}
              <div className="flex-1 overflow-hidden bg-[#f8f9fa]">
                {menuTab === "pokedex" ? <PokedexTab /> : <SettingsTab />}
              </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Document Scanner Modal */}
      <BattleArena
        latestMessage={latestAshlyMessage?.text}
        chatRef={chatRef}
        messages={messages}
        showScanner={showScanner}
        setShowScanner={setShowScanner}
      />
    </div>
  )
}

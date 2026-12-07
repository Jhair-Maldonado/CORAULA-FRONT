'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Search01Icon,
  SentIcon,
  RefreshIcon,
  BookOpen01Icon
} from 'hugeicons-react';
import { CardSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { AvisoHorarioMensajeria } from '@/components/mensajeria/AvisoHorarioMensajeria';
import { BotonReportarMensaje } from '@/components/mensajeria/BotonReportarMensaje';
import { ModalNuevaConversacion } from '@/components/mensajeria/ModalNuevaConversacion';
import { ModalReportarMensaje, type ReportTarget } from '@/components/mensajeria/ModalReportarMensaje';
import { CONTENT_MAX, filterConversationRows, type ConversationRow } from '@/adapters/messagingAdapter';
import { useCan } from '@/hooks/useCan';
import { useConversations } from '@/hooks/useConversations';
import { useConversationThread } from '@/hooks/useConversationThread';
import { useMessagingRole } from '@/hooks/useMessagingRole';
import { useSendingHours } from '@/hooks/useSendingHours';

export function ChatPadre() {
  const canRead = useCan('conversation.read');
  const canStart = useCan('conversation.start');
  const role = useMessagingRole();
  const conversations = useConversations(canRead, role);
  const [chatActivoId, setChatActivoId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [newOpen, setNewOpen] = useState(false);

  // Filtrado simple por asunto, hijo o docente
  const filteredChats = filterConversationRows(conversations.rows, 'ALL', searchTerm);
  const chatSeleccionado: ConversationRow | undefined = conversations.rows.find(c => c.id === chatActivoId) ?? filteredChats[0];

  if (!canRead) {
    return <ErrorState title="No pudimos cargar la mensajería" message="No tienes permiso para esta acción." />;
  }
  if (conversations.loading) return <CardSkeleton />;
  if (conversations.error) {
    return (
      <ErrorState
        title="No pudimos cargar la mensajería"
        message={conversations.error}
        onRetry={conversations.forbidden ? undefined : conversations.reload}
      />
    );
  }

  return (
    <div className="w-full h-full flex flex-col font-sans overflow-hidden animate-in fade-in">

      {/* CONTENEDOR ESTILO WHATSAPP WEB */}
      <div className="w-full flex-1 bg-white rounded-2xl border border-line shadow-sm overflow-hidden flex flex-col md:flex-row">

        {/* COLUMNA IZQUIERDA: LISTA DE CONVERSACIONES */}
        <div className="w-full md:w-[320px] lg:w-[350px] border-r border-line flex flex-col shrink-0 bg-white">

          {/* Header Lista */}
          <div className="p-4 border-b border-line bg-neutral/30 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-black text-ink leading-tight uppercase tracking-wider">Docentes a Cargo</h2>
              <p className="text-[10px] font-bold text-muted mt-0.5">Comunicación directa</p>
            </div>
            {canStart && (
              <button
                type="button"
                onClick={() => setNewOpen(true)}
                className="px-3 py-2 rounded-xl bg-accent text-white text-[11px] font-black hover:bg-accent/90 transition-colors cursor-pointer"
              >
                Nueva conversación
              </button>
            )}
          </div>

          {/* Buscador */}
          <div className="p-3 border-b border-line flex flex-col gap-2 bg-white">
            <div className="flex items-center gap-2 bg-neutral/60 border border-line/60 rounded-xl px-3 py-2">
              <Search01Icon size={16} className="text-muted shrink-0" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por hijo o profesor..."
                aria-label="Buscar conversación"
                className="w-full bg-transparent text-[11px] font-bold text-ink outline-none placeholder:text-muted/70"
              />
            </div>
          </div>

          {/* Lista de Chats */}
          <div className="flex-1 overflow-y-auto divide-y divide-line/40">
            {conversations.notice && (
              <p role="alert" className="p-3 text-[11px] text-accent bg-accent-soft">{conversations.notice}</p>
            )}
            {filteredChats.length > 0 ? filteredChats.map(chat => {
              const isSelected = chat.id === chatSeleccionado?.id;

              return (
                <div
                  key={chat.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setChatActivoId(chat.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChatActivoId(chat.id); } }}
                  className={`p-3.5 flex items-center gap-3 cursor-pointer transition-colors ${
                    isSelected ? 'bg-accent/10 border-l-4 border-l-accent' : 'hover:bg-neutral/40 border-l-4 border-l-transparent'
                  }`}
                >
                  {/* Icono de la conversación */}
                  <div className="relative shrink-0">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center border ${isSelected ? 'bg-accent text-white border-accent' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                      <BookOpen01Icon size={18} />
                    </div>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <h3 className={`text-[11px] font-black truncate ${isSelected ? 'text-accent' : 'text-ink'}`}>{chat.title}</h3>
                      <span className="text-[9px] text-muted font-bold shrink-0 ml-1">{chat.activityLabel}</span>
                    </div>

                    <div className="flex items-center justify-between">
                      <p className={`text-[10px] truncate ${isSelected ? 'font-bold text-ink' : 'font-medium text-muted'}`}>{chat.studentName} · {chat.othersLabel}</p>
                    </div>
                  </div>
                </div>
              );
            }) : (
              <div className="p-6 text-center text-[11px] font-bold text-muted">
                {conversations.rows.length === 0
                  ? 'Todavía no tienes conversaciones. Inicia una con «Nueva conversación».'
                  : 'No se encontraron conversaciones que coincidan con la búsqueda.'}
              </div>
            )}
            {conversations.hasMore && (
              <div className="p-3 text-center">
                <button type="button" onClick={conversations.loadMore} disabled={conversations.loadingMore}
                  className="text-[11px] font-black text-accent hover:underline disabled:opacity-50">
                  {conversations.loadingMore ? 'Cargando...' : 'Cargar más conversaciones'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* COLUMNA DERECHA: VENTANA DE CONVERSACIÓN */}
        {chatSeleccionado ? (
          <VentanaConversacion key={chatSeleccionado.id} conversation={chatSeleccionado} onRefreshList={conversations.refresh} />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-muted">
            <p className="text-xs font-bold">Selecciona una conversación para continuar</p>
          </div>
        )}

      </div>

      <ModalNuevaConversacion
        open={newOpen}
        mode="GUARDIAN"
        onClose={() => setNewOpen(false)}
        onCreated={(created) => {
          conversations.addConversation(created);
          setChatActivoId(created.id);
        }}
      />
    </div>
  );
}

function VentanaConversacion({ conversation, onRefreshList }: { conversation: ConversationRow; onRefreshList: () => void }) {
  const role = useMessagingRole();
  const canSend = useCan('conversation.send');
  const canReport = useCan('message.report');
  const withinHours = useSendingHours();
  const thread = useConversationThread(conversation.id, true, role);
  const [nuevoTexto, setNuevoTexto] = useState<string>('');
  const [toReport, setToReport] = useState<ReportTarget | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const lastMessageId = thread.messages[thread.messages.length - 1]?.id;

  // Auto-scroll al final de la conversación
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [lastMessageId, thread.loading]);

  const handleEnviarMensaje = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevoTexto.trim() || thread.sending || !withinHours || !canSend) return;
    // El texto se conserva en el campo hasta que el backend confirma el envío (también ante el filtro de palabras).
    if (await thread.send(nuevoTexto)) setNuevoTexto('');
  };

  return (
    <div className="flex-1 flex flex-col bg-[#efeae2]/20 relative">

      {/* Header Chat Activo */}
      <div className="p-3.5 px-6 bg-white border-b border-line flex items-center justify-between shrink-0 shadow-xs z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-accent text-white flex items-center justify-center shadow-sm">
            <BookOpen01Icon size={18} />
          </div>
          <div>
            <h3 className="text-xs font-black text-ink uppercase tracking-wider">{thread.header?.title ?? conversation.title}</h3>
            <p className="text-[10px] font-bold text-muted flex items-center gap-1.5 mt-0.5">
              <span className="text-ink">{thread.header?.studentName ?? conversation.studentName}</span>
              • {thread.header?.participantsLabel ?? conversation.othersLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => { thread.refresh(); onRefreshList(); }}
          title="Actualizar mensajes"
          className="text-muted hover:text-ink transition-colors p-1.5 rounded-lg hover:bg-neutral flex items-center gap-1 text-[11px] font-bold"
        >
          <RefreshIcon size={16} />
          <span>Actualizar</span>
        </button>
      </div>

      {thread.loading ? (
        <div className="flex-1 p-6"><CardSkeleton /></div>
      ) : thread.error ? (
        <div className="flex-1">
          <ErrorState
            title="No pudimos cargar la conversación"
            message={thread.error}
            onRetry={thread.forbidden || thread.notFound ? onRefreshList : thread.reload}
          />
        </div>
      ) : (
        <>
          {/* Área de Mensajes */}
          <div
            ref={chatContainerRef}
            className="flex-1 p-4 md:p-6 overflow-y-auto flex flex-col gap-3"
          >
            {thread.hasOlder && (
              <div className="flex justify-center mb-2">
                <button type="button" onClick={thread.loadOlder} disabled={thread.loadingOlder}
                  className="bg-white border border-line px-3 py-1 rounded-full text-[9px] font-bold text-muted shadow-sm hover:text-ink disabled:opacity-50">
                  {thread.loadingOlder ? 'Cargando...' : 'Cargar anteriores'}
                </button>
              </div>
            )}
            {thread.notice && <p role="alert" className="p-3 bg-accent-soft text-accent rounded-xl text-[11px] font-bold">{thread.notice}</p>}
            {thread.messages.length === 0 && (
              <p className="text-center text-[11px] font-bold text-muted">Esta conversación todavía no tiene mensajes.</p>
            )}

            {thread.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col max-w-[85%] md:max-w-[70%] rounded-2xl p-3 shadow-sm ${
                  msg.mine
                    ? 'self-end bg-accent text-white rounded-br-sm'
                    : 'self-start bg-white text-ink border border-line rounded-bl-sm'
                }`}
              >
                {!msg.mine && (
                  <span className="text-[9px] font-black uppercase tracking-wider text-accent mb-1">{msg.senderName} · {msg.roleLabel}</span>
                )}
                <p className={`text-[11px] font-medium leading-relaxed break-words whitespace-pre-wrap ${msg.mine ? 'text-white/95' : 'text-ink/90'}`}>{msg.text}</p>

                <div className={`flex items-center justify-end gap-2 mt-1.5 text-[8px] font-bold ${msg.mine ? 'text-white/70' : 'text-muted'}`}>
                  {!msg.mine && canReport && (
                    <BotonReportarMensaje
                      reported={msg.reported}
                      senderName={msg.senderName}
                      onClick={() => setToReport({ id: msg.id, senderName: msg.senderName, text: msg.text, timeLabel: msg.timeLabel })}
                    />
                  )}
                  <span>{msg.timeLabel}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Caja de Entrada de Mensaje */}
          <div className="px-3 md:px-4 pt-2.5 bg-white border-t border-line shrink-0">
            <AvisoHorarioMensajeria withinHours={withinHours} />
            {thread.sendError && (
              <p role="alert" className="mt-1.5 p-2.5 bg-accent-soft text-accent rounded-lg text-[11px] font-bold">{thread.sendError}</p>
            )}
          </div>
          <form
            onSubmit={handleEnviarMensaje}
            className="p-3 md:p-4 bg-white flex items-center gap-3 shrink-0"
          >
            <input
              type="text"
              value={nuevoTexto}
              maxLength={CONTENT_MAX}
              disabled={!withinHours || !canSend}
              onChange={(e) => setNuevoTexto(e.target.value)}
              placeholder="Escribe un mensaje al profesor..."
              aria-label="Mensaje"
              className="flex-1 bg-neutral border border-line rounded-xl px-4 py-2.5 text-[11px] font-bold text-ink outline-none focus:border-accent transition-colors placeholder:text-muted/70 disabled:opacity-60"
            />

            <button
              type="submit"
              disabled={!nuevoTexto.trim() || thread.sending || !withinHours || !canSend}
              aria-label="Enviar mensaje"
              className="w-10 h-10 rounded-xl bg-accent text-white flex items-center justify-center hover:bg-accent/90 disabled:opacity-40 disabled:pointer-events-none transition-all shadow-sm shrink-0 cursor-pointer"
            >
              <SentIcon size={16} />
            </button>
          </form>
        </>
      )}

      <ModalReportarMensaje message={toReport} onClose={() => setToReport(null)} onSubmit={thread.report} />
    </div>
  );
}

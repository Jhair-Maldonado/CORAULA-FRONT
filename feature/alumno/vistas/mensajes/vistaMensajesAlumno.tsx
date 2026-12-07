'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlumnoHeader } from '@/components/alumno/AlumnoHeader';
import { CardSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { AvisoHorarioMensajeria } from '@/components/mensajeria/AvisoHorarioMensajeria';
import { BotonReportarMensaje } from '@/components/mensajeria/BotonReportarMensaje';
import { ModalReportarMensaje, type ReportTarget } from '@/components/mensajeria/ModalReportarMensaje';
import { CONTENT_MAX, filterConversationRows, type ConversationRow } from '@/adapters/messagingAdapter';
import { useCan } from '@/hooks/useCan';
import { useConversations } from '@/hooks/useConversations';
import { useConversationThread } from '@/hooks/useConversationThread';
import { useMessagingRole } from '@/hooks/useMessagingRole';
import { useSendingHours } from '@/hooks/useSendingHours';
import { Search, Send, RefreshCw } from 'lucide-react';

// El alumno solo responde y reporta: no inicia conversaciones (la matriz del backend reserva el alta al docente y al apoderado).
export default function VistaMensajesAlumno() {
  const canRead = useCan('conversation.read');
  const role = useMessagingRole();
  const conversations = useConversations(canRead, role);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  // El hilo abierto registra aquí su actualización para que «Actualizar» refresque lista e hilo.
  const refreshThread = useRef<(() => void) | null>(null);
  const registerRefresh = useCallback((refresh: (() => void) | null) => { refreshThread.current = refresh; }, []);

  const filteredContactos = filterConversationRows(conversations.rows, 'ALL', searchTerm);
  const selected: ConversationRow | undefined = conversations.rows.find((c) => c.id === selectedId) ?? filteredContactos[0];

  if (!canRead) {
    return <ErrorState title="No pudimos cargar tus mensajes" message="No tienes permiso para esta acción." />;
  }

  if (conversations.loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4">
            <CardSkeleton />
            <div className="mt-2"><CardSkeleton /></div>
          </div>
          <div className="lg:col-span-8">
            <CardSkeleton />
          </div>
        </div>
      </div>
    );
  }

  if (conversations.error) {
    return (
      <ErrorState
        title="No pudimos cargar tus mensajes"
        message={conversations.error}
        onRetry={conversations.forbidden ? undefined : conversations.reload}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <AlumnoHeader
        eyebrow="Canal Institucional"
        title="Mensajes y Consultas Académicas"
        subtitle="Comunicación directa y supervisada con tus docentes"
        actionRight={(
          <button
            type="button"
            onClick={() => { conversations.refresh(); refreshThread.current?.(); }}
            className="px-3 py-2 rounded-lg border border-line bg-white text-[11px] font-bold text-muted hover:text-ink flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Actualizar</span>
          </button>
        )}
      />

      {/* Chat Layout: Contacts List Left + Active Conversation Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Conversations Column (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-[#E5E7EB] p-4 shadow-xs flex flex-col gap-3">
          {/* Search Box */}
          <div className="flex items-center gap-2 bg-[#F3F4F6] rounded-lg px-3 py-2 text-xs text-[#6B7280]">
            <Search className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
            <input
              type="text"
              placeholder="Buscar docente o asunto..."
              aria-label="Buscar conversación"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-transparent outline-none w-full text-xs text-[#111827] placeholder:text-[#6B7280]"
            />
          </div>

          {conversations.notice && <p role="alert" className="p-2.5 rounded-lg bg-accent-soft text-accent text-[11px] font-medium">{conversations.notice}</p>}

          {/* Conversations List */}
          <div className="flex flex-col gap-1.5 max-h-[500px] overflow-y-auto">
            {filteredContactos.length === 0 && (
              <p className="p-3 text-center text-[11px] text-[#6B7280]">
                {conversations.rows.length === 0
                  ? 'Todavía no tienes conversaciones. Tu docente o tu apoderado pueden iniciar una.'
                  : 'No se encontraron conversaciones con esa búsqueda.'}
              </p>
            )}
            {filteredContactos.map((c) => {
              const isSelected = c.id === selected?.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left p-3 rounded-lg transition-all cursor-pointer flex flex-col gap-1 ${
                    isSelected
                      ? 'bg-[#FFE4E6] text-[#BE123C]'
                      : 'bg-white hover:bg-slate-50 border border-transparent hover:border-[#E5E7EB]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[13px] font-bold ${
                        isSelected ? 'text-[#BE123C]' : 'text-[#111827]'
                      }`}
                    >
                      {c.title}
                    </span>
                    <span className="text-[10px] text-[#6B7280]">
                      {c.activityLabel}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] font-semibold ${
                      isSelected ? 'text-[#BE123C]' : 'text-[#6B7280]'
                    }`}
                  >
                    {c.othersLabel}
                  </span>
                </button>
              );
            })}
            {conversations.hasMore && (
              <button type="button" onClick={conversations.loadMore} disabled={conversations.loadingMore}
                className="p-2 text-[11px] font-bold text-accent hover:underline disabled:opacity-50">
                {conversations.loadingMore ? 'Cargando...' : 'Cargar más conversaciones'}
              </button>
            )}
          </div>
        </div>

        {/* Right: Active Conversation (8 cols) */}
        {selected ? (
          <HiloAlumno key={selected.id} conversation={selected} onRefreshList={conversations.refresh} registerRefresh={registerRefresh} />
        ) : (
          <div className="lg:col-span-8 bg-white rounded-xl border border-[#E5E7EB] p-6 shadow-xs text-center text-xs text-[#6B7280]">
            Selecciona una conversación para continuar.
          </div>
        )}
      </div>
    </div>
  );
}

function HiloAlumno({ conversation, onRefreshList, registerRefresh }: { conversation: ConversationRow; onRefreshList: () => void; registerRefresh: (refresh: (() => void) | null) => void }) {
  const role = useMessagingRole();
  const canSend = useCan('conversation.send');
  const canReport = useCan('message.report');
  const withinHours = useSendingHours();
  const thread = useConversationThread(conversation.id, true, role);
  const [nuevoMensaje, setNuevoMensaje] = useState('');
  const [toReport, setToReport] = useState<ReportTarget | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastMessageId = thread.messages[thread.messages.length - 1]?.id;
  const { refresh } = thread;

  useEffect(() => {
    registerRefresh(refresh);
    return () => registerRefresh(null);
  }, [refresh, registerRefresh]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [lastMessageId]);

  const handleEnviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevoMensaje.trim() || thread.sending || !withinHours || !canSend) return;
    // El texto se conserva en el campo hasta que el backend confirma el envío.
    if (await thread.send(nuevoMensaje)) setNuevoMensaje('');
  };

  if (thread.loading) {
    return <div className="lg:col-span-8"><CardSkeleton /></div>;
  }

  if (thread.error) {
    return (
      <div className="lg:col-span-8">
        <ErrorState
          title="No pudimos cargar la conversación"
          message={thread.error}
          onRetry={thread.forbidden || thread.notFound ? onRefreshList : thread.reload}
        />
      </div>
    );
  }

  return (
    <div className="lg:col-span-8 bg-white rounded-xl border border-[#E5E7EB] p-5 sm:p-6 shadow-xs flex flex-col gap-4">
      {/* Chat Top Header */}
      <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
        <div>
          <h3 className="text-sm font-bold text-[#111827] flex items-center gap-2">
            {thread.header?.title ?? conversation.title}
          </h3>
          <span className="text-[11px] text-[#6B7280] font-medium mt-0.5 block">
            {thread.header?.participantsLabel ?? conversation.othersLabel}
          </span>
        </div>
      </div>

      {/* Messages Thread Container */}
      <div className="flex flex-col gap-3 min-h-[340px] max-h-[420px] overflow-y-auto pr-1">
        {thread.hasOlder && (
          <button type="button" onClick={thread.loadOlder} disabled={thread.loadingOlder}
            className="self-center text-[11px] font-bold text-[#6B7280] hover:text-[#111827] disabled:opacity-50">
            {thread.loadingOlder ? 'Cargando...' : 'Cargar anteriores'}
          </button>
        )}
        {thread.notice && <p role="alert" className="p-2.5 rounded-lg bg-accent-soft text-accent text-[11px] font-medium">{thread.notice}</p>}
        {thread.messages.length === 0 && (
          <p className="text-center text-xs text-[#6B7280]">Esta conversación todavía no tiene mensajes.</p>
        )}
        {thread.messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col max-w-[85%] sm:max-w-[75%] p-3 rounded-xl text-xs ${
              msg.mine
                ? 'ml-auto bg-[#FFE4E6] text-[#111827] rounded-br-none'
                : 'mr-auto bg-[#F3F4F6] text-[#111827] rounded-bl-none'
            }`}
          >
            {!msg.mine && <span className="text-[10px] font-bold text-[#6B7280] mb-1">{msg.senderName} · {msg.roleLabel}</span>}
            <p className="leading-relaxed whitespace-pre-wrap break-words">{msg.text}</p>
            <div className="flex items-center justify-end gap-2 mt-1">
              {!msg.mine && canReport && (
                <BotonReportarMensaje
                  reported={msg.reported}
                  senderName={msg.senderName}
                  onClick={() => setToReport({ id: msg.id, senderName: msg.senderName, text: msg.text, timeLabel: msg.timeLabel })}
                />
              )}
              <span
                className={`text-[9px] ${
                  msg.mine ? 'text-[#BE123C]' : 'text-[#6B7280]'
                }`}
              >
                {msg.timeLabel}
              </span>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div>
        <AvisoHorarioMensajeria withinHours={withinHours} />
        {thread.sendError && <p role="alert" className="mt-1.5 p-2.5 rounded-lg bg-accent-soft text-accent text-xs font-medium">{thread.sendError}</p>}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleEnviar}
        className="flex items-center gap-2 pt-3 border-t border-[#E5E7EB]"
      >
        <input
          type="text"
          value={nuevoMensaje}
          maxLength={CONTENT_MAX}
          disabled={!withinHours || !canSend}
          aria-label="Mensaje"
          onChange={(e) => setNuevoMensaje(e.target.value)}
          placeholder="Escribe tu consulta académica..."
          className="flex-1 bg-[#F3F4F6] border-none rounded-lg px-3.5 py-2.5 text-xs text-[#111827] placeholder:text-[#6B7280] outline-none focus:ring-1 focus:ring-[#BE123C]/30 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!nuevoMensaje.trim() || thread.sending || !withinHours || !canSend}
          className="px-4 py-2.5 rounded-lg bg-[#BE123C] hover:bg-[#9F1239] disabled:opacity-50 text-white text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
        >
          <span>Enviar</span>
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>

      <ModalReportarMensaje message={toReport} onClose={() => setToReport(null)} onSubmit={thread.report} />
    </div>
  );
}

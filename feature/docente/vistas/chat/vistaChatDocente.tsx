// feature/docente/vistas/chat/vistaChatDocente.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Send,
  Flag,
  X,
  RefreshCw,
  MessageSquarePlus,
  ClipboardList
} from 'lucide-react';
import { CardSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { AvisoHorarioMensajeria } from '@/components/mensajeria/AvisoHorarioMensajeria';
import { ModalNuevaConversacion } from '@/components/mensajeria/ModalNuevaConversacion';
import { ModalReportarMensaje, type ReportTarget } from '@/components/mensajeria/ModalReportarMensaje';
import { CONTENT_MAX, CONVERSATION_FILTERS, filterConversationRows, initialsOf, type ConversationFilter, type ConversationRow } from '@/adapters/messagingAdapter';
import { useCan } from '@/hooks/useCan';
import { useConversations } from '@/hooks/useConversations';
import { useConversationThread } from '@/hooks/useConversationThread';
import { useMessagingRole } from '@/hooks/useMessagingRole';
import { useSendingHours } from '@/hooks/useSendingHours';

import ModalReportarIncidencia, { type IncidentMessage } from './ModalReportarIncidencia';
import type { IncidenciaResponse } from '@/types/incidenciasApi';

export default function VistaChatDocente() {
  const canRead = useCan('conversation.read');
  const canStart = useCan('conversation.start');
  const role = useMessagingRole();
  const conversations = useConversations(canRead, role);
  const [filter, setFilter] = useState<ConversationFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [newOpen, setNewOpen] = useState(false);

  const filtradas = filterConversationRows(conversations.rows, filter, searchQuery);
  const selected: ConversationRow | undefined = conversations.rows.find(row => row.id === selectedId) ?? filtradas[0];

  if (!canRead) {
    return <ErrorState title="No pudimos cargar los mensajes" message="No tienes permiso para esta acción." />;
  }

  if (conversations.loading) {
    return (
      <div className="h-[750px] bg-white rounded-2xl border border-[#E5E7EB] p-6">
        <CardSkeleton />
      </div>
    );
  }

  if (conversations.error) {
    return (
      <ErrorState
        title="No pudimos cargar los mensajes"
        message={conversations.error}
        onRetry={conversations.forbidden ? undefined : conversations.reload}
      />
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-[#E5E7EB] shadow-2xs overflow-hidden flex flex-col md:flex-row h-[calc(100vh-140px)] min-h-[580px]">
      {/* PANEL IZQUIERDO: CONVERSACIONES & BUSCADOR (Frame AVY9a Contacts Subsidebar) */}
      <aside className="w-full md:w-80 lg:w-96 border-r border-[#E5E7EB] flex flex-col shrink-0 bg-[#FAFBFD]">
        {/* Search Bar */}
        <div className="p-3.5 border-b border-[#E5E7EB] bg-white space-y-2">
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]"
            />
            <input
              type="text"
              placeholder="Buscar estudiante o apoderado..."
              aria-label="Buscar conversación"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-[#F3F4F6] border border-transparent focus:border-[#BE123C] focus:bg-white rounded-lg text-xs text-[#111827] focus:outline-hidden transition-all"
            />
          </div>
          {canStart && (
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="w-full py-2 text-xs font-bold rounded-lg bg-accent text-white hover:bg-accent/90 transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              <MessageSquarePlus size={14} aria-hidden="true" />
              <span>Nueva conversación</span>
            </button>
          )}
        </div>

        {/* Filtro Todas / Con alumno / Solo apoderado (derivado de los participantes) */}
        <div role="group" aria-label="Filtrar conversaciones" className="flex border-b border-[#E5E7EB] bg-white p-1 gap-1">
          {CONVERSATION_FILTERS.map(option => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                filter === option.value
                  ? 'bg-[#BE123C] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827] hover:bg-[#F3F4F6]'
              }`}
            >
              <span>{option.label}</span>
            </button>
          ))}
        </div>

        {/* Lista de Chats (Frame AVY9a Chat List) */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#E5E7EB]/60 custom-scrollbar">
          {conversations.notice && (
            <p role="alert" className="p-3 text-[11px] text-accent bg-accent-soft">{conversations.notice}</p>
          )}
          {filtradas.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748B]">
              {conversations.rows.length === 0
                ? 'Todavía no tienes conversaciones. Inicia una con «Nueva conversación».'
                : 'No se encontraron conversaciones con este filtro.'}
            </div>
          ) : (
            filtradas.map((conversacion) => {
              const isSelected = selected?.id === conversacion.id;

              return (
                <button
                  key={conversacion.id}
                  type="button"
                  onClick={() => setSelectedId(conversacion.id)}
                  className={`w-full p-3.5 flex items-center gap-3 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-white border-l-4 border-l-[#BE123C] shadow-2xs'
                      : 'hover:bg-white/80'
                  }`}
                >
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full bg-[#FFE4E6] text-[#BE123C] font-extrabold text-xs flex items-center justify-center border border-[#BE123C]/20">
                      {initialsOf(conversacion.avatarName)}
                    </div>
                  </div>

                  {/* Info del chat */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-[#111827] truncate">
                        {conversacion.title}
                      </span>
                      <span className="text-[10px] text-[#64748B] shrink-0 font-medium">
                        {conversacion.activityLabel}
                      </span>
                    </div>

                    <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                      {conversacion.kindLabel} · {conversacion.othersLabel}
                    </p>
                  </div>
                </button>
              );
            })
          )}
          {conversations.hasMore && (
            <div className="p-3 text-center">
              <button
                type="button"
                onClick={conversations.loadMore}
                disabled={conversations.loadingMore}
                className="text-xs font-bold text-accent hover:underline disabled:opacity-50"
              >
                {conversations.loadingMore ? 'Cargando...' : 'Cargar más conversaciones'}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* PANEL DERECHO: CONVERSACIÓN ACTIVA (Frame AVY9a Conversation Area) */}
      {selected ? (
        <PanelConversacion key={selected.id} conversation={selected} onRefreshList={conversations.refresh} />
      ) : (
        <section className="flex-1 flex flex-col bg-white">
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#64748B]">
            <p className="text-sm font-semibold">Selecciona una conversación para continuar</p>
          </div>
        </section>
      )}

      <ModalNuevaConversacion
        open={newOpen}
        mode="TEACHER"
        onClose={() => setNewOpen(false)}
        onCreated={(created) => {
          conversations.addConversation(created);
          setSelectedId(created.id);
        }}
      />
    </div>
  );
}

interface PanelConversacionProps {
  conversation: ConversationRow;
  onRefreshList: () => void;
}

function PanelConversacion({ conversation, onRefreshList }: PanelConversacionProps) {
  const role = useMessagingRole();
  const canSend = useCan('conversation.send');
  const canReport = useCan('message.report');
  const withinHours = useSendingHours();
  const thread = useConversationThread(conversation.id, true, role);
  const [mensajeTexto, setMensajeTexto] = useState('');
  const [toDirector, setToDirector] = useState<ReportTarget | null>(null);
  const [toIncident, setToIncident] = useState<IncidentMessage | null>(null);
  const [incidentMessageIds, setIncidentMessageIds] = useState<Set<number>>(new Set());
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastMessageId = thread.messages[thread.messages.length - 1]?.id;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [lastMessageId]);

  // El aviso de «incidencia registrada» se retira solo a los 4 s.
  useEffect(() => {
    if (!reportFeedback) return;
    const timer = setTimeout(() => setReportFeedback(null), 4000);
    return () => clearTimeout(timer);
  }, [reportFeedback]);

  const handleEnviarMensaje = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mensajeTexto.trim() || thread.sending || !withinHours || !canSend) return;
    // Sin actualización optimista: el texto se conserva en el campo hasta que el backend confirma el envío.
    if (await thread.send(mensajeTexto)) setMensajeTexto('');
  };

  const handleReported = (incident: IncidenciaResponse, mensajeId: number) => {
    setIncidentMessageIds((prev) => new Set([...prev, mensajeId]));
    setReportFeedback(`Incidencia registrada para ${incident.studentName}.`);
  };

  if (thread.loading) {
    return (
      <section className="flex-1 flex flex-col bg-white p-6">
        <CardSkeleton />
      </section>
    );
  }

  if (thread.error) {
    return (
      <section className="flex-1 flex flex-col bg-white">
        <ErrorState
          title="No pudimos cargar la conversación"
          message={thread.error}
          onRetry={thread.forbidden || thread.notFound ? onRefreshList : thread.reload}
        />
      </section>
    );
  }

  return (
    <section className="flex-1 flex flex-col bg-white">
      {/* Header de conversación */}
      <div className="p-4 border-b border-[#E5E7EB] flex items-center justify-between bg-white shrink-0">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="w-10 h-10 rounded-full bg-[#FFE4E6] text-[#BE123C] font-extrabold text-xs flex items-center justify-center border border-[#BE123C]/20">
              {initialsOf(conversation.avatarName)}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-[#111827]">
              {thread.header?.title ?? conversation.title}
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#64748B]">
                {thread.header?.studentName ?? conversation.studentName} · {thread.header?.kindLabel ?? conversation.kindLabel}
              </span>
            </div>
            <p className="text-[10px] text-[#64748B]">{thread.header?.participantsLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 text-[#64748B]">
          <button
            type="button"
            onClick={() => { thread.refresh(); onRefreshList(); }}
            className="p-2 hover:bg-[#F3F4F6] rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-bold"
            title="Actualizar mensajes"
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* Mensajes Area (Frame AVY9a Messages Area) */}
      <div className="flex-1 p-5 overflow-y-auto space-y-3.5 bg-[#F9FAFB] custom-scrollbar">
        {thread.hasOlder && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={thread.loadOlder}
              disabled={thread.loadingOlder}
              className="text-[10px] font-bold text-[#64748B] bg-[#E5E7EB]/60 px-3 py-1 rounded-full uppercase tracking-wider hover:text-[#111827] disabled:opacity-50"
            >
              {thread.loadingOlder ? 'Cargando...' : 'Cargar anteriores'}
            </button>
          </div>
        )}

        {thread.notice && (
          <p role="alert" className="p-3 bg-accent-soft text-accent rounded-xl text-xs font-medium">{thread.notice}</p>
        )}

        {/* Toast de confirmación de incidencia */}
        {reportFeedback && (
          <div
            role="status"
            className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center justify-between gap-2 shadow-xs animate-in fade-in"
          >
            <span>{reportFeedback}</span>
            <button
              type="button"
              onClick={() => setReportFeedback(null)}
              className="p-1 hover:text-emerald-950"
              aria-label="Cerrar notificación"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {thread.messages.length === 0 && (
          <p className="text-center text-xs text-[#64748B]">Esta conversación todavía no tiene mensajes.</p>
        )}

        {thread.messages.map((msg) => {
          const esDocente = msg.mine;
          const incidentDone = incidentMessageIds.has(msg.id);

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${
                esDocente ? 'items-end' : 'items-start'
              }`}
            >
              {!esDocente && (
                <span className="text-[10px] font-bold text-[#64748B] mb-1 px-1">{msg.senderName} · {msg.roleLabel}</span>
              )}
              <div className="flex flex-wrap items-center gap-1.5 group max-w-[85%]">
                <div
                  className={`px-4 py-2.5 rounded-2xl text-xs shadow-2xs leading-relaxed ${
                    esDocente
                      ? 'bg-[#BE123C] text-white rounded-tr-none'
                      : 'bg-white text-[#111827] border border-[#E5E7EB] rounded-tl-none'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                </div>

                {/* Acciones sobre mensajes de otros: reporte a la Dirección (RF-43) e incidencia disciplinaria (RF-21) */}
                {!esDocente && canReport && (
                  <button
                    type="button"
                    disabled={msg.reported}
                    onClick={() => setToDirector({ id: msg.id, senderName: msg.senderName, text: msg.text, timeLabel: msg.timeLabel })}
                    className={`p-1.5 rounded-lg transition-all text-xs flex items-center gap-1 shrink-0 ${
                      msg.reported
                        ? 'text-rose-700 bg-rose-50 border border-rose-200 cursor-default'
                        : 'text-[#64748B] hover:text-rose-700 hover:bg-rose-50 cursor-pointer'
                    }`}
                    title={msg.reported ? 'Este mensaje ya fue reportado a la Dirección' : 'Reportar este mensaje al Director'}
                    aria-label={msg.reported ? 'Mensaje reportado' : `Reportar al Director el mensaje de ${msg.senderName}`}
                  >
                    <Flag size={14} className={msg.reported ? 'fill-rose-600 text-rose-600' : ''} aria-hidden="true" />
                    <span className="text-[10px] font-bold">{msg.reported ? 'Reportado' : 'Reportar al Director'}</span>
                  </button>
                )}
                {!esDocente && (
                  <button
                    type="button"
                    disabled={incidentDone}
                    onClick={() => setToIncident({ id: msg.id, text: msg.text, timeLabel: msg.timeLabel })}
                    className={`p-1.5 rounded-lg transition-all text-xs flex items-center gap-1 shrink-0 ${
                      incidentDone
                        ? 'text-rose-700 bg-rose-50 border border-rose-200 cursor-default'
                        : 'text-[#64748B] hover:text-rose-700 hover:bg-rose-50 cursor-pointer'
                    }`}
                    title={incidentDone ? 'Incidencia ya registrada' : 'Registrar una incidencia disciplinaria a partir de este mensaje'}
                    aria-label={incidentDone ? 'Incidencia registrada' : `Registrar incidencia por el mensaje de ${msg.senderName}`}
                  >
                    <ClipboardList size={14} aria-hidden="true" />
                    <span className="text-[10px] font-bold">{incidentDone ? 'Incidencia registrada' : 'Registrar incidencia'}</span>
                  </button>
                )}
              </div>

              <span className="text-[10px] text-[#94A3B8] mt-1 px-1 flex items-center gap-1 font-medium">
                {msg.timeLabel}
              </span>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Container (Frame AVY9a Input Container) */}
      <div className="px-3.5 pt-2.5 bg-white border-t border-[#E5E7EB] shrink-0">
        <AvisoHorarioMensajeria withinHours={withinHours} />
        {thread.sendError && (
          <p role="alert" className="mt-1.5 p-2.5 bg-accent-soft text-accent rounded-lg text-xs font-medium">{thread.sendError}</p>
        )}
      </div>
      <form
        onSubmit={handleEnviarMensaje}
        className="p-3.5 bg-white flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          placeholder="Escribe tu mensaje..."
          aria-label="Mensaje"
          maxLength={CONTENT_MAX}
          value={mensajeTexto}
          disabled={!withinHours || !canSend}
          onChange={(e) => setMensajeTexto(e.target.value)}
          className="flex-1 px-4 py-2.5 text-xs bg-[#F3F4F6] border border-transparent focus:border-[#BE123C] focus:bg-white rounded-xl focus:outline-hidden transition-all text-[#111827] disabled:opacity-60"
        />

        <button
          type="submit"
          disabled={!mensajeTexto.trim() || thread.sending || !withinHours || !canSend}
          className="p-2.5 bg-[#BE123C] hover:bg-rose-800 text-white rounded-xl transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
          title="Enviar mensaje"
          aria-label="Enviar mensaje"
        >
          <Send size={16} />
        </button>
      </form>

      {/* Reporte a la Dirección (RF-43) */}
      <ModalReportarMensaje message={toDirector} onClose={() => setToDirector(null)} onSubmit={thread.report} />

      {/* Registro de incidencia disciplinaria (RF-21) */}
      <ModalReportarIncidencia
        isOpen={toIncident !== null}
        onClose={() => setToIncident(null)}
        studentName={conversation.studentName}
        studentId={conversation.studentId}
        studentSubtitle={conversation.kindLabel}
        mensaje={toIncident}
        onReported={handleReported}
      />
    </section>
  );
}

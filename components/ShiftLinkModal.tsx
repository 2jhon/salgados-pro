import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  X
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { getValidAccessToken } from '../lib/supabase';
import { AppSection, ManagerShiftLink } from '../types';

interface ShiftLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  managerId: string;
  managerName: string;
  sections: AppSection[];
  initialSectionId?: string;
}

export const ShiftLinkModal: React.FC<ShiftLinkModalProps> = ({
  isOpen,
  onClose,
  workspaceId,
  managerId,
  managerName,
  sections,
  initialSectionId
}) => {
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    initialSectionId || sections[0]?.id || ''
  );
  const [linkData, setLinkData] = useState<ManagerShiftLink | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);

  useEffect(() => {
    if (initialSectionId) {
      setSelectedSectionId(initialSectionId);
    } else if (sections.length > 0 && !sections.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId(sections[0].id);
    }
  }, [initialSectionId, sections]);

  const loadLink = async (regenerate = false) => {
    if (!workspaceId || !managerId || !selectedSectionId) return;
    if (workspaceId === 'ws_demo_company') {
      setErrorMsg('Links de turno pelo WhatsApp não funcionam no Modo Demonstração offline. Entre com sua conta real.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setConfirmRegenerate(false);
    try {
      const requestLink = async (accessToken: string) => {
        return fetch('/api/shift-links/get-or-create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`
          },
          body: JSON.stringify({
            workspaceId,
            managerId,
            sectionId: selectedSectionId,
            regenerate
          })
        });
      };

      let accessToken = await getValidAccessToken(false);
      if (!accessToken) {
        throw new Error('Sessão expirada. Saia e entre novamente com seu PIN para renovar a autorização.');
      }

      let resp = await requestLink(accessToken);
      if (resp.status === 401) {
        const freshToken = await getValidAccessToken(true);
        if (freshToken) {
          resp = await requestLink(freshToken);
        } else {
          throw new Error('Sua sessão expirou neste aparelho. Clique em Sair e entre novamente com seu PIN.');
        }
      }

      const data = await resp.json();
      if (!resp.ok || !data.link) {
        throw new Error(data.error || 'Erro ao gerar link do turno.');
      }

      setLinkData(data.link);
      if (regenerate) {
        toast.success('Novo link gerado! O link anterior foi invalidado.');
      }
    } catch (e: any) {
      setErrorMsg(e.message || 'Falha ao obter link do turno.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && selectedSectionId) {
      loadLink(false);
    }
  }, [isOpen, selectedSectionId, managerId]);

  if (!isOpen) return null;

  const selectedSection = sections.find((s) => s.id === selectedSectionId);
  const fullUrl = linkData
    ? `${window.location.origin}/?turno=${encodeURIComponent(linkData.token)}`
    : '';

  const whatsappMessage = linkData
    ? `📋 *LINK DO TURNO — ${selectedSection?.name || 'Barraca'}*\n\nOlá! Use este link para anotar o que está faltando, desperdícios/utilizados e a contagem de sobra no final do turno:\n\n${fullUrl}\n\n_(Vinculado à gerência de ${managerName})_`
    : '';

  const whatsappHref = whatsappMessage
    ? `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`
    : '#';

  const handleCopy = async () => {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      toast.success('Link copiado! Cole no WhatsApp do funcionário.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('Não foi possível copiar automaticamente.');
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-6 animate-in fade-in">
      <div className="bg-white w-full max-w-md rounded-t-[2.5rem] sm:rounded-[2.5rem] p-6 sm:p-8 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
              <Link2 size={24} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                Link do Funcionário
              </h3>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Gerente: {managerName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] bg-slate-100 hover:bg-slate-200 text-slate-500 rounded-full flex items-center justify-center transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {sections.length > 1 && (
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
              Aba Vinculada
            </label>
            <select
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl font-bold text-xs uppercase text-slate-700 outline-none focus:border-emerald-500"
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {sections.length === 0 ? (
          <div className="p-5 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 font-bold text-center">
            Este colaborador ainda não possui nenhuma aba (Barraca/Fábrica) autorizada. Vincule uma aba antes de gerar o link.
          </div>
        ) : loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 size={28} className="animate-spin text-emerald-600" />
            <span className="text-xs font-black uppercase tracking-widest">
              Preparando link seguro...
            </span>
          </div>
        ) : errorMsg ? (
          <div className="p-5 bg-rose-50 border border-rose-200 rounded-2xl text-center space-y-3">
            <p className="text-xs font-bold text-rose-700">{errorMsg}</p>
            <button
              type="button"
              onClick={() => loadLink(false)}
              className="px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-black uppercase"
            >
              Tentar Novamente
            </button>
          </div>
        ) : linkData ? (
          <>
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-center">
              <div className="bg-white p-3 rounded-2xl inline-block border border-slate-100 shadow-sm">
                <QRCodeSVG value={fullUrl} size={136} />
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                O funcionário abre este link direto do WhatsApp, anota o que precisa, desperdícios/utilizados e a sobra final — <strong>sem acessar financeiro ou senha</strong>.
              </p>
              <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-mono text-slate-600 break-all select-all">
                {fullUrl}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[48px] py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-95"
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? 'Copiado!' : 'Copiar Link'}
              </button>

              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[48px] py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-95 shadow-lg shadow-emerald-600/20"
              >
                <MessageCircle size={16} />
                WhatsApp
              </a>
            </div>

            <div className="pt-2 border-t border-slate-100">
              {!confirmRegenerate ? (
                <button
                  type="button"
                  onClick={() => setConfirmRegenerate(true)}
                  className="w-full min-h-[42px] py-2.5 text-rose-600 hover:bg-rose-50 rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RefreshCw size={13} />
                  Gerar Novo Link (Invalidar Anterior)
                </button>
              ) : (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl space-y-2.5 text-center">
                  <p className="text-[11px] font-bold text-rose-800 flex items-center justify-center gap-1.5">
                    <ShieldAlert size={14} /> O link antigo deixará de funcionar na hora!
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerate(false)}
                      className="flex-1 py-2 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase text-slate-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => loadLink(true)}
                      className="flex-1 py-2 bg-rose-600 text-white rounded-xl text-[10px] font-black uppercase"
                    >
                      Confirmar Troca
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};

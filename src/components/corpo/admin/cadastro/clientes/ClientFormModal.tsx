import React, { useState, useEffect, useRef } from 'react';
import { desmascarar } from '@/utils/monetario';
import { useForm, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { X, AlertTriangle } from 'lucide-react';
import { useGatekeeper } from '@/hooks/useGatekeeper';
import { RegistrationTab } from './tabs/RegistrationTab';
import { FinancialTab } from './tabs/FinancialTab';
import { CommercialTab } from './tabs/CommercialTab';
import { DeliveryTab } from './tabs/DeliveryTab';
import { clientSchema, ClientFormValues } from './schema';
import { limparDocumentoAlfa } from '@/utils/cnpjAlfanumerico';
import {
  Cliente,
  insertCliente,
  updateCliente,
  getCliente,
} from '@/data/clientes/clientes';
import { getFornecedor } from '@/data/fornecedores/fornecedores';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import TabNavigation from '@/components/common/TabNavigation';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import Carregamento from '@/utils/carregamento';
import FormFooter from '@/components/common/FormFooter2';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';

// Suprime warning do findDOMNode temporariamente
if (typeof window !== 'undefined') {
  const originalError = console.error;
  console.error = (...args) => {
    if (typeof args[0] === 'string' && args[0].includes('findDOMNode')) {
      return;
    }
    originalError(...args);
  };
}

interface ClientFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientToEdit?: Cliente | null;
  onSuccess?: (busca?: string) => void;
  /** Só consulta (quem tem "Ver" e não tem "Editar"): campos desativados e sem salvar. */
  somenteLeitura?: boolean;
}

const tabs = [
  { name: 'Dados Cadastrais', key: 'registration' },
  { name: 'Dados Financeiros', key: 'financial' },
  { name: 'Dados Comerciais', key: 'commercial' },
  { name: 'Dados Entrega', key: 'delivery' },
];

export default function ClientFormModal({
  isOpen,
  onClose,
  clientToEdit,
  onSuccess,
  somenteLeitura = false,
}: ClientFormModalProps) {
  const [activeTab, setActiveTab] = useState('registration');
  const [showGatekeeperModal, setShowGatekeeperModal] = useState(false);
  const [modalConfirmAba, setModalConfirmAba] = useState(false);
  const [abaPendente, setAbaPendente] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);

  const [editandoViaGatekeeper, setEditandoViaGatekeeper] = useState(false);
  // Guarda o código/nome do cliente sendo editado via modal de duplicado (para o título)
  const [gatekeeperEditInfo, setGatekeeperEditInfo] = useState<{ id: string; nome: string } | null>(null);
  const isEditing = !!clientToEdit || editandoViaGatekeeper;

  const methods = useForm<ClientFormValues>({
    resolver: zodResolver(clientSchema),
    defaultValues: {
      tipoPessoa: 'J',
      documento: '',
      isentoIE: false,
      isentoIM: false,
      isentoSuframa: false,
      enderecoCobrancaIgual: true,
      contatos: [],
      pessoasContato: [],
      vendedores: [],
      classePagamento: 'A',
      pais: 1058,
      limiteCredito: '0',
      credito: 'S',
      icms: 'N',
      aceitaAtraso: false,
      diasAtraso: '0',
      faixaFinanceira: '',
      banco: undefined,
      formaPagamento: '',
      precoVenda: '0', // Desconto Aplicado padrão "0 - BALCÃO"
      bairro: '',
      nome: '',
      nomeFantasia: '',
      email: '',
      cep: '',
      endereco: '',
      cidade: '',
      uf: '',
      numero: '',
      complemento: '',
    },
    // 'onChange' (antes 'onTouched'): revalida cada campo ao alterar, limpando
    // o erro assim que fica válido. Com 'onTouched', os selects (que não marcam
    // "touched", pois não chamam field.onBlur) nunca revalidavam, então erros
    // marcados pela validação de troca de aba (trigger) ficavam presos —
    // campos preenchidos (ex.: Classificação) seguiam mostrando "obrigatório".
    mode: 'onChange',
  });

  const { watch, handleSubmit, reset, formState, trigger, setValue } = methods;
  const documento = watch('documento');
  const { errors } = formState;

  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar({
    title: isEditing ? 'Confirmar alteração' : 'Confirmar cadastro',
    message: isEditing
      ? 'Deseja realmente salvar as alterações deste cliente?'
      : 'Deseja realmente cadastrar este cliente?',
  });

  // Gatekeeper hook - só verifica se NÃO estiver editando
  const { matches } = useGatekeeper(documento, !isEditing);
  const prevMatchesRef = useRef(0);

  // Mostra modal de duplicidade APENAS quando matches mudam de 0 para >0
  // e o documento tem tamanho válido (CPF=14 com máscara, CNPJ=18 com máscara)
  useEffect(() => {
    const docLimpo = limparDocumentoAlfa(documento || '');
    const docCompleto = docLimpo.length === 11 || docLimpo.length === 14;

    if (matches.length > 0 && prevMatchesRef.current === 0 && !isEditing && docCompleto) {
      setShowGatekeeperModal(true);
    }
    prevMatchesRef.current = matches.length;
  }, [matches, isEditing, documento]);

  // Reset form when opening/closing or changing edit mode
  useEffect(() => {
    const loadData = async () => {
      if (isOpen) {
        prevMatchesRef.current = 0;
        setShowGatekeeperModal(false);
        setEditandoViaGatekeeper(false);
        setGatekeeperEditInfo(null);
        setActiveTab('registration'); // sempre abre na 1ª aba (Dados Cadastrais)
        setAbaPendente(null);
        if (clientToEdit) {
          setIsLoadingData(true);
          try {
            const fullCliente = await getCliente(clientToEdit.codcli);

            // Função para normalizar tipos de contato (compatibilidade com dados antigos)
            const normalizarContatos = (contatos: any[]) => {
              if (!Array.isArray(contatos)) return [];
              return contatos.map((c) => ({
                ...c,
                // Converter tipo antigo 'phone' para 'celular'
                type: c.type === 'phone' ? 'celular' : c.type,
              }));
            };

            // Parse contatos se for string JSON
            // Suporta formato antigo (array) e novo (objeto com telefones, pessoas e vendedores)
            let contatosParsed: any[] = [];
            let pessoasContatoParsed: any[] = [];
            let vendedoresParsed: any[] = [];
            try {
              const parsed = fullCliente.contato
                ? JSON.parse(fullCliente.contato)
                : null;

              if (parsed) {
                // Novo formato: { telefones: [...], pessoas: [...], vendedores: [...] }
                if (parsed.telefones || parsed.pessoas || parsed.vendedores) {
                  contatosParsed = normalizarContatos(parsed.telefones || []);
                  pessoasContatoParsed = parsed.pessoas || [];
                  vendedoresParsed = parsed.vendedores || [];
                } else if (Array.isArray(parsed)) {
                  // Formato antigo: array direto de contatos
                  contatosParsed = normalizarContatos(parsed);
                }
              }
            } catch {
              contatosParsed = [];
              pessoasContatoParsed = [];
              vendedoresParsed = [];
            }

            reset({
              tipoPessoa: (fullCliente.tipo as 'F' | 'J' | 'E') || 'J',
              documento: fullCliente.cpfcgc || '',
              nome: (fullCliente.nome || '').trim().substring(0, 40),
              nomeFantasia: (fullCliente.nomefant || '')
                .trim()
                .substring(0, 30),
              email: fullCliente.email || '',
              tipoCliente:
                (String(fullCliente.tipocliente || '').trim() as 'R' | 'F' | 'L' | 'S' | 'X') ||
                null,
              situacaoTributaria: fullCliente.sit_tributaria
                ? (String(fullCliente.sit_tributaria).trim() as '1' | '2' | '3' | '4')
                : null,
              tipoEmpresa:
                (String(fullCliente.tipoemp || '').trim() as
                  | 'EPP' | 'EP' | 'EF' | 'ME' | 'NL' | 'PF'
                  | 'MEI' | 'EI' | 'LTDA' | 'SLU' | 'S/S' | 'S/A' | 'MGP') || null,
              classeCliente: String(fullCliente.codcc || '').trim(),
              inscricaoEstadual:
                fullCliente.iest === 'ISENTO' ? 'ISENTO' : fullCliente.iest,
              isentoIE: fullCliente.iest === 'ISENTO',
              inscricaoMunicipal:
                fullCliente.imun === 'ISENTO' ? 'ISENTO' : fullCliente.imun,
              isentoIM: fullCliente.imun === 'ISENTO',
              suframa:
                fullCliente.isuframa === 'ISENTO'
                  ? 'ISENTO'
                  : fullCliente.isuframa,
              isentoSuframa: fullCliente.isuframa === 'ISENTO',
              cep: fullCliente.cep || '',
              endereco: fullCliente.ender || '',
              bairro: fullCliente.bairro || '',
              cidade: fullCliente.cidade || '',
              uf: fullCliente.uf || '',
              numero: fullCliente.numero || '',
              complemento: fullCliente.complemento || '',
              pais: Number(fullCliente.codpais) || 1058, // ✅ CORRIGIDO: Number()
              limiteCredito: String(fullCliente.limite || '0'),
              credito: fullCliente.status === '1' || fullCliente.status === 'S' ? 'S' : 'N',
              classePagamento:
                (fullCliente.claspgto as 'A' | 'B' | 'C' | 'X') || 'A',
              aceitaAtraso: (fullCliente.atraso || 0) > 0,
              diasAtraso: String(fullCliente.atraso || '0'),
              icms: (fullCliente.icms as 'S' | 'N') || 'N',
              faixaFinanceira: fullCliente.faixafin || '',
              // Banco lido com offset +1 (convenção do Delphi)
              banco: (fullCliente.banco == null || String(fullCliente.banco).trim() === '') ? undefined : Number(fullCliente.banco) + 1,
              formaPagamento: fullCliente.formaPagamento || '',
              enderecoCobrancaIgual:
                typeof fullCliente.cobrancaIgual === 'boolean'
                  ? fullCliente.cobrancaIgual
                  : (fullCliente.ender === fullCliente.endercobr &&
                     fullCliente.cep === fullCliente.cepcobr),
              endercobr: fullCliente.endercobr || '',
              numerocobr: fullCliente.numerocobr || '',
              bairrocobr: fullCliente.bairrocobr || '',
              cidadecobr: fullCliente.cidadecobr || '',
              ufcobr: fullCliente.ufcobr || '',
              cepcobr: fullCliente.cepcobr || '',
              complementocobr: fullCliente.complementocobr || '',
              referenciacobr: fullCliente.referenciacobr || '',
              tipoPessoaEntrega: fullCliente.tipoPessoaEntrega || 'F',
              nomeEntrega: fullCliente.nomeEntrega || '',
              emailEntrega: fullCliente.emailEntrega || '',
              cepEntrega: fullCliente.cepEntrega || '',
              enderecoEntrega: fullCliente.enderecoEntrega || '',
              numeroEntrega: fullCliente.numeroEntrega || '',
              complementoEntrega: fullCliente.complementoEntrega || '',
              referenciaEntrega: fullCliente.referenciaEntrega || '',
              bairroEntrega: fullCliente.bairroEntrega || '',
              cidadeEntrega: fullCliente.cidadeEntrega || '',
              ufEntrega: fullCliente.ufEntrega || '',
              paisEntrega: fullCliente.paisEntrega || '',
              iestEntrega: fullCliente.iestEntrega || '',
              imunEntrega: fullCliente.imunEntrega || '',
              suframaEntrega: fullCliente.suframaEntrega || '',
              acrescimo: String(fullCliente.acrescimo || 0),
              desconto: String(fullCliente.desconto || 0),
              // Preço de Venda Kick Back: checkbox derivado da coluna kickback (0/1)
              precoVendaKickback: (Number(fullCliente.kickback) || 0) >= 1,
              // Desconto Aplicado (coluna prvenda, códigos 0-7)
              precoVenda: String(fullCliente.prvenda ?? '0'),
              // Bloquear Preço de Venda (coluna bloquear_preco 'S'/'N')
              benmd: fullCliente.bloquear_preco === 'S' ? 'S' : 'N',
              // Hab. Suframa (coluna habilitasuframa 'S'/'N')
              habilitasuframa: fullCliente.habilitasuframa === 'S' ? 'S' : 'N',
              // Ponto de referência principal (coluna referencia)
              referencia: fullCliente.referencia || '',
              obs: (fullCliente.obs || '').substring(0, 500),
              // Mapear local_entrega do banco para habilitarLocalEntrega do frontend
              habilitarLocalEntrega: fullCliente.local_entrega === 'S' || fullCliente.local_entrega === '1' ? '1' : '0',
              contatos: contatosParsed,
              pessoasContato: pessoasContatoParsed,
              vendedores_list:
                vendedoresParsed.length > 0
                  ? vendedoresParsed
                  : fullCliente.vendedores_list &&
                    fullCliente.vendedores_list.length > 0
                  ? fullCliente.vendedores_list
                  : fullCliente.codvend
                  ? [{ sellerId: fullCliente.codvend, segmentoId: '' }]
                  : [],
            });
          } catch (error) {
            console.error(
              'Erro ao carregar dados completos do cliente:',
              error,
            );
            toast.error(
              'Erro ao carregar dados completos. Algumas informações podem estar faltando.',
            );

            // Parse contatos fallback (com normalização de tipos antigos)
            let contatosParsedFallback: any[] = [];
            let pessoasContatoFallback: any[] = [];
            let vendedoresFallback: any[] = [];
            try {
              const parsed = clientToEdit.contato
                ? JSON.parse(clientToEdit.contato)
                : null;

              if (parsed) {
                if (parsed.telefones || parsed.pessoas || parsed.vendedores) {
                  contatosParsedFallback = (parsed.telefones || []).map((c: any) => ({ ...c, type: c.type === 'phone' ? 'celular' : c.type }));
                  pessoasContatoFallback = parsed.pessoas || [];
                  vendedoresFallback = parsed.vendedores || [];
                } else if (Array.isArray(parsed)) {
                  contatosParsedFallback = parsed.map((c: any) => ({ ...c, type: c.type === 'phone' ? 'celular' : c.type }));
                }
              }
            } catch {
              contatosParsedFallback = [];
              pessoasContatoFallback = [];
              vendedoresFallback = [];
            }

            // Fallback to passed data (partial)
            reset({
              tipoPessoa: (clientToEdit.tipo as 'F' | 'J' | 'E') || 'J',
              documento: clientToEdit.cpfcgc || '',
              nome: (clientToEdit.nome || '').trim().substring(0, 40),
              nomeFantasia: (clientToEdit.nomefant || '')
                .trim()
                .substring(0, 30),
              tipoCliente:
                (String(clientToEdit.tipocliente || '').trim() as 'R' | 'F' | 'L' | 'S' | 'X') || null,
              situacaoTributaria: clientToEdit.sit_tributaria
                ? (String(clientToEdit.sit_tributaria).trim() as '1' | '2' | '3' | '4')
                : null,
              tipoEmpresa:
                (String(clientToEdit.tipoemp || '').trim() as
                  | 'EPP' | 'EP' | 'EF' | 'ME' | 'NL' | 'PF'
                  | 'MEI' | 'EI' | 'LTDA' | 'SLU' | 'S/S' | 'S/A' | 'MGP') || null,
              inscricaoEstadual:
                clientToEdit.iest === 'ISENTO' ? 'ISENTO' : clientToEdit.iest,
              isentoIE: clientToEdit.iest === 'ISENTO',
              inscricaoMunicipal:
                clientToEdit.imun === 'ISENTO' ? 'ISENTO' : clientToEdit.imun,
              isentoIM: clientToEdit.imun === 'ISENTO',
              suframa:
                clientToEdit.isuframa === 'ISENTO'
                  ? 'ISENTO'
                  : clientToEdit.isuframa,
              isentoSuframa: clientToEdit.isuframa === 'ISENTO',
              cep: clientToEdit.cep || '',
              endereco: clientToEdit.ender || '',
              bairro: clientToEdit.bairro || '',
              cidade: clientToEdit.cidade || '',
              uf: clientToEdit.uf || '',
              numero: clientToEdit.numero || '',
              complemento: clientToEdit.complemento || '',
              pais: Number(clientToEdit.codpais) || 1058, // ✅ CORRIGIDO: Number()
              limiteCredito: String(clientToEdit.limite || 0),
              classeCliente: String(clientToEdit.codcc || '').trim(),
              classePagamento:
                (clientToEdit.claspgto as 'A' | 'B' | 'C' | 'X') || 'A',
              enderecoCobrancaIgual: true,
              acrescimo: String(clientToEdit.acrescimo || 0),
              desconto: String(clientToEdit.desconto || 0),
              precoVendaKickback: (Number(clientToEdit.kickback) || 0) >= 1,
              precoVenda: String(clientToEdit.prvenda ?? '0'),
              // Bloquear Preço de Venda (coluna bloquear_preco 'S'/'N')
              benmd: clientToEdit.bloquear_preco === 'S' ? 'S' : 'N',
              // Hab. Suframa (coluna habilitasuframa 'S'/'N')
              habilitasuframa: clientToEdit.habilitasuframa === 'S' ? 'S' : 'N',
              // Ponto de referência principal (coluna referencia)
              referencia: clientToEdit.referencia || '',
              obs: (clientToEdit.obs || '').substring(0, 500),
              // Mapear local_entrega do banco para habilitarLocalEntrega do frontend
              habilitarLocalEntrega: clientToEdit.local_entrega === 'S' || clientToEdit.local_entrega === '1' ? '1' : '0',
              contatos: contatosParsedFallback,
              pessoasContato: pessoasContatoFallback,
              vendedores_list:
                vendedoresFallback.length > 0
                  ? vendedoresFallback
                  : clientToEdit.vendedores_list &&
                    clientToEdit.vendedores_list.length > 0
                  ? clientToEdit.vendedores_list
                  : clientToEdit.codvend
                  ? [{ sellerId: clientToEdit.codvend, segmentoId: '' }]
                  : [],
            });
          } finally {
            setIsLoadingData(false);
          }
        } else {
          // Novo cadastro - limpa form
          reset({
            tipoPessoa: 'J',
            documento: '',
            isentoIE: false,
            isentoIM: false,
            isentoSuframa: false,
            enderecoCobrancaIgual: true,
            contatos: [],
            vendedores: [],
            vendedores_list: [],
            classePagamento: 'A',
            pais: 1058, // ✅ CORRIGIDO: number
            limiteCredito: '0',
            credito: 'S',
            icms: 'N',
            aceitaAtraso: false,
            diasAtraso: '0',
            faixaFinanceira: '',
            banco: undefined,
            formaPagamento: '',
            precoVenda: '0', // Desconto Aplicado padrão "0 - BALCÃO"
          });
        }
      }
    };
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, clientToEdit]);

  // Aproveita o cadastro de um FORNECEDOR com o mesmo CNPJ para PRÉ-PREENCHER o
  // formulário de NOVO cliente (identificação + endereço + inscrições em comum).
  // Não entra em modo edição: ao salvar, um cliente novo é criado. Campos
  // exclusivos de cliente (Tipo Cliente, Situação Tributária, Classe) seguem
  // vazios para o usuário completar.
  const aproveitarFornecedor = async (id: string) => {
    try {
      setIsLoadingData(true);
      const f = await getFornecedor(id);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const set = (name: any, val: any) =>
        setValue(name, val, { shouldDirty: true });

      if (f.tipo) set('tipoPessoa', String(f.tipo).trim());
      set('nome', (f.nome || '').trim().substring(0, 40));
      set('nomeFantasia', (f.nome_fant || '').trim().substring(0, 30));

      // Endereço
      set('cep', (f.cep || '').replace(/\D/g, ''));
      set('endereco', f.endereco || '');
      set('numero', f.numero || '');
      set('complemento', f.complemento || '');
      set('bairro', f.bairro || '');
      set('cidade', f.cidade || '');
      set('uf', f.uf || '');
      set('referencia', f.referencia || '');
      if (f.codpais) set('pais', Number(f.codpais) || 1058);

      // Inscrições (detecta ISENTO)
      const iestIsento = String(f.iest || '').toUpperCase() === 'ISENTO';
      set('isentoIE', iestIsento);
      set('inscricaoEstadual', iestIsento ? 'ISENTO' : f.iest || '');
      const imunIsento = String(f.imun || '').toUpperCase() === 'ISENTO';
      set('isentoIM', imunIsento);
      set('inscricaoMunicipal', imunIsento ? 'ISENTO' : f.imun || '');
      const sufIsento = String(f.isuframa || '').toUpperCase() === 'ISENTO';
      set('isentoSuframa', sufIsento);
      set('suframa', sufIsento ? 'ISENTO' : f.isuframa || '');

      // Tipo de empresa (se compatível com as opções do cliente)
      if (f.tipoemp) set('tipoEmpresa', String(f.tipoemp).trim());

      setShowGatekeeperModal(false);
      toast.success(
        'Dados do fornecedor aproveitados. Complete os campos do cliente e salve.',
      );
    } catch (error) {
      console.error('Erro ao aproveitar fornecedor:', error);
      toast.error('Não foi possível carregar os dados do fornecedor.');
    } finally {
      setIsLoadingData(false);
    }
  };

  // Converte todos os campos texto para maiúscula antes de salvar
  const toUpper = (val: any): string => {
    if (val === null || val === undefined) return '';
    return String(val).toUpperCase();
  };

  const toLower = (val: any): string => {
    if (val === null || val === undefined) return '';
    return String(val).toLowerCase();
  };

  const onSubmit = async (data: ClientFormValues) => {
    setIsSubmitting(true);
    try {
      if (isEditing && (clientToEdit || gatekeeperEditInfo)) {
        // updateCliente espera apenas Cliente, não (id, data).
        // Em edição via modal de duplicado, clientToEdit é null — usa o código do gatekeeper.
        const codcliEdicao = clientToEdit?.codcli ?? gatekeeperEditInfo!.id;
        const clienteToUpdate: Cliente = {
          codcli: codcliEdicao,
          cpfcgc: limparDocumentoAlfa(data.documento || ''),
          nome: toUpper(data.nome),
          nomefant: toUpper(data.nomeFantasia),
          tipo: data.tipoPessoa,
          tipocliente: data.tipoCliente || '',
          sit_tributaria: data.situacaoTributaria ? Number(data.situacaoTributaria) : null,
          tipoemp: data.tipoEmpresa || '',
          email: toLower(data.email),
          debito: clientToEdit?.debito || 0,
          limite: desmascarar(String(data.limiteCredito || '')) || 0,
          claspgto: data.classePagamento || 'A',
          codcc: data.classeCliente || '',
          codigo_filial: clientToEdit?.codigo_filial || 1,
          bairro: toUpper(data.bairro),
          // Banco gravado com offset -1 (convenção do Delphi: dbclien.banco = código_dbbanco_cobranca - 1)
          banco: data.banco ? String((Number(data.banco) || 1) - 1) : '',
          ender: toUpper(data.endereco),
          cidade: toUpper(data.cidade),
          uf: toUpper(data.uf),
          cep: data.cep || '',
          numero: toUpper(data.numero),
          complemento: toUpper(data.complemento),
          codpais: data.pais,
          iest: toUpper(data.inscricaoEstadual),
          imun: toUpper(data.inscricaoMunicipal),
          isuframa: toUpper(data.suframa),
          status: data.credito === 'S' ? '1' : '2',
          icms: data.icms || 'N',
          atraso: data.aceitaAtraso ? (Number(data.diasAtraso) || 0) : 0,
          faixafin: toUpper(data.faixaFinanceira),
          obs: toUpper(data.obs),
          contatos: data.contatos || [],
          pessoasContato: data.pessoasContato || [],
          vendedores_list: data.vendedores_list || [],
          // Campos de cobrança
          enderecoCobrancaIgual: data.enderecoCobrancaIgual,
          endercobr: toUpper(data.enderecoCobrancaIgual
            ? data.endereco
            : data.endercobr),
          cidadecobr: toUpper(data.enderecoCobrancaIgual
            ? data.cidade
            : data.cidadecobr),
          bairrocobr: toUpper(data.enderecoCobrancaIgual
            ? data.bairro
            : data.bairrocobr),
          ufcobr: toUpper(data.enderecoCobrancaIgual ? data.uf : data.ufcobr),
          cepcobr: data.enderecoCobrancaIgual ? data.cep : data.cepcobr,
          numerocobr: toUpper(data.enderecoCobrancaIgual
            ? data.numero
            : data.numerocobr),
          complementocobr: toUpper(data.enderecoCobrancaIgual
            ? data.complemento
            : data.complementocobr),
          referenciacobr: toUpper(data.referenciacobr),
          // Campos comerciais
          acrescimo: Number(data.acrescimo) || 0,
          desconto: Number(data.desconto) || 0,
          // Local de Entrega - mapeia habilitarLocalEntrega para local_entrega no banco
          local_entrega: data.habilitarLocalEntrega === '1' ? 'S' : 'N',
          // Formas de pagamento (IDs separados por vírgula) - salvas no JSON do campo contato
          formaPagamento: data.formaPagamento || '',
          // Dados de entrega (também gravados no JSON do campo contato)
          tipoPessoaEntrega: data.tipoPessoaEntrega,
          nomeEntrega: data.nomeEntrega,
          emailEntrega: data.emailEntrega,
          cepEntrega: data.cepEntrega,
          enderecoEntrega: data.enderecoEntrega,
          numeroEntrega: data.numeroEntrega,
          complementoEntrega: data.complementoEntrega,
          referenciaEntrega: data.referenciaEntrega,
          bairroEntrega: data.bairroEntrega,
          cidadeEntrega: data.cidadeEntrega,
          ufEntrega: data.ufEntrega,
          paisEntrega: data.paisEntrega,
          iestEntrega: data.iestEntrega,
          imunEntrega: data.imunEntrega,
          suframaEntrega: data.suframaEntrega,
          // Preço de Venda Kick Back (checkbox) -> coluna kickback 0/1 (igual ao Delphi)
          kickback: data.precoVendaKickback ? 1 : 0,
          // Desconto Aplicado (Preço de Venda no Delphi) -> coluna prvenda (códigos 0-7)
          prvenda:
            data.precoVenda &&
            data.precoVenda !== 'undefined' &&
            data.precoVenda !== 'null'
              ? String(data.precoVenda).slice(0, 1)
              : '0',
          // Bloquear Preço de Venda (checkbox) -> coluna bloquear_preco 'S'/'N' (igual ao Delphi)
          bloquear_preco: data.benmd === 'S' ? 'S' : 'N',
          // Hab. Suframa (Sim/Não) -> coluna habilitasuframa 'S'/'N' (igual ao Delphi)
          habilitasuframa: data.habilitasuframa === 'S' ? 'S' : 'N',
          // Vendedor principal -> coluna codvend (igual ao Delphi)
          codvend: data.vendedores_list?.[0]?.sellerId || clientToEdit?.codvend || '',
          // Ponto de referência -> coluna referencia
          referencia: toUpper(data.referencia),
        } as Cliente;

        await updateCliente(clienteToUpdate);
        toast.success('Cliente atualizado com sucesso!');
      } else {
        // insertCliente também precisa de campos obrigatórios
        const clienteToInsert: Cliente = {
          codcli: '',
          cpfcgc: limparDocumentoAlfa(data.documento || ''),
          nome: toUpper(data.nome),
          nomefant: toUpper(data.nomeFantasia),
          tipo: data.tipoPessoa,
          tipocliente: data.tipoCliente || '',
          sit_tributaria: data.situacaoTributaria ? Number(data.situacaoTributaria) : null,
          tipoemp: data.tipoEmpresa || '',
          email: toLower(data.email),
          debito: 0,
          limite: desmascarar(String(data.limiteCredito || '')) || 0,
          claspgto: data.classePagamento || 'A',
          codcc: data.classeCliente || '',
          codigo_filial: 1,
          bairro: toUpper(data.bairro),
          // Banco gravado com offset -1 (convenção do Delphi: dbclien.banco = código_dbbanco_cobranca - 1)
          banco: data.banco ? String((Number(data.banco) || 1) - 1) : '',
          ender: toUpper(data.endereco),
          cidade: toUpper(data.cidade),
          uf: toUpper(data.uf),
          cep: data.cep || '',
          numero: toUpper(data.numero),
          complemento: toUpper(data.complemento),
          codpais: data.pais,
          iest: toUpper(data.inscricaoEstadual),
          imun: toUpper(data.inscricaoMunicipal),
          isuframa: toUpper(data.suframa),
          status: data.credito === 'S' ? '1' : '2',
          icms: data.icms || 'N',
          atraso: data.aceitaAtraso ? (Number(data.diasAtraso) || 0) : 0,
          faixafin: toUpper(data.faixaFinanceira),
          obs: toUpper(data.obs),
          contatos: data.contatos || [],
          pessoasContato: data.pessoasContato || [],
          vendedores_list: data.vendedores_list || [],
          // Campos de cobrança
          enderecoCobrancaIgual: data.enderecoCobrancaIgual,
          endercobr: toUpper(data.enderecoCobrancaIgual
            ? data.endereco
            : data.endercobr),
          cidadecobr: toUpper(data.enderecoCobrancaIgual
            ? data.cidade
            : data.cidadecobr),
          bairrocobr: toUpper(data.enderecoCobrancaIgual
            ? data.bairro
            : data.bairrocobr),
          ufcobr: toUpper(data.enderecoCobrancaIgual ? data.uf : data.ufcobr),
          cepcobr: data.enderecoCobrancaIgual ? data.cep : data.cepcobr,
          numerocobr: toUpper(data.enderecoCobrancaIgual
            ? data.numero
            : data.numerocobr),
          complementocobr: toUpper(data.enderecoCobrancaIgual
            ? data.complemento
            : data.complementocobr),
          referenciacobr: toUpper(data.referenciacobr),
          // Campos comerciais
          acrescimo: Number(data.acrescimo) || 0,
          desconto: Number(data.desconto) || 0,
          // Local de Entrega - mapeia habilitarLocalEntrega para local_entrega no banco
          local_entrega: data.habilitarLocalEntrega === '1' ? 'S' : 'N',
          // Formas de pagamento (IDs separados por vírgula) - salvas no JSON do campo contato
          formaPagamento: data.formaPagamento || '',
          // Dados de entrega (também gravados no JSON do campo contato)
          tipoPessoaEntrega: data.tipoPessoaEntrega,
          nomeEntrega: data.nomeEntrega,
          emailEntrega: data.emailEntrega,
          cepEntrega: data.cepEntrega,
          enderecoEntrega: data.enderecoEntrega,
          numeroEntrega: data.numeroEntrega,
          complementoEntrega: data.complementoEntrega,
          referenciaEntrega: data.referenciaEntrega,
          bairroEntrega: data.bairroEntrega,
          cidadeEntrega: data.cidadeEntrega,
          ufEntrega: data.ufEntrega,
          paisEntrega: data.paisEntrega,
          iestEntrega: data.iestEntrega,
          imunEntrega: data.imunEntrega,
          suframaEntrega: data.suframaEntrega,
          // Preço de Venda Kick Back (checkbox) -> coluna kickback 0/1 (igual ao Delphi)
          kickback: data.precoVendaKickback ? 1 : 0,
          // Desconto Aplicado (Preço de Venda no Delphi) -> coluna prvenda (códigos 0-7)
          prvenda:
            data.precoVenda &&
            data.precoVenda !== 'undefined' &&
            data.precoVenda !== 'null'
              ? String(data.precoVenda).slice(0, 1)
              : '0',
          // Bloquear Preço de Venda (checkbox) -> coluna bloquear_preco 'S'/'N' (igual ao Delphi)
          bloquear_preco: data.benmd === 'S' ? 'S' : 'N',
          // Hab. Suframa (Sim/Não) -> coluna habilitasuframa 'S'/'N' (igual ao Delphi)
          habilitasuframa: data.habilitasuframa === 'S' ? 'S' : 'N',
          // Vendedor principal -> coluna codvend (igual ao Delphi)
          codvend: data.vendedores_list?.[0]?.sellerId || '',
          // Ponto de referência -> coluna referencia
          referencia: toUpper(data.referencia),
        } as Cliente;

        const resultado = await insertCliente(clienteToInsert);
        const codigoGerado = resultado?.codcli || resultado?.codigo || '';
        toast.success(`Cliente cadastrado com sucesso!${codigoGerado ? ` Código: ${codigoGerado}` : ''}`, { duration: 5000 });
      }

      // Filtra a listagem pelo nome (ou documento) do cliente salvo
      if (onSuccess) onSuccess(data.nome || data.documento);
      onClose();
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Erro ao processar solicitação';
      toast.error(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = async () => {
    console.log('🔘 Botão clicado!');

    // Tenta submeter
    try {
      await handleSubmit(
        (data: ClientFormValues) => {
          console.log('✅ Validação passou! Confirmando...');
          // Só pergunta depois de validar: pede confirmação e salva ao confirmar
          pedirConfirmacao(() => onSubmit(data));
        },
        (errors) => {
          // Navegar para a aba do primeiro erro na ORDEM das abas (cadastrais → financeiros → comerciais → entrega)
          const tabOrder = ['registration', 'financial', 'commercial', 'delivery'];
          const errorFields = Object.keys(errors);
          const firstErrorField = errorFields.sort((a, b) => {
            const tabA = tabOrder.indexOf(getTabForField(a));
            const tabB = tabOrder.indexOf(getTabForField(b));
            return tabA - tabB;
          })[0];
          const errorTab = getTabForField(firstErrorField);

          if (errorTab && errorTab !== activeTab) {
            setActiveTab(errorTab);
          }

          setTimeout(() => {
            const fieldElement = document.querySelector(
              `[name="${firstErrorField}"]`,
            ) as HTMLElement;
            if (fieldElement) {
              const inputElement =
                fieldElement.tagName === 'INPUT' ||
                fieldElement.tagName === 'SELECT' ||
                fieldElement.tagName === 'TEXTAREA'
                  ? fieldElement
                  : (fieldElement.querySelector(
                      'input, select, textarea',
                    ) as HTMLElement);

              if (inputElement) {
                inputElement.focus();
                inputElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }
            }
          }, 200);

          // Toast simples
          const fieldName = getFieldLabel(firstErrorField);
          const msg = errors[firstErrorField]?.message || 'Campo obrigatório';
          toast.error(`${fieldName}: ${msg}`);
        },
      )();
    } catch (error) {
      console.error('💥 Erro no submit:', error);
    }
  };

  // Determina em qual aba está o campo
  const getTabForField = (field: string): string => {
    const registrationFields = [
      'tipoPessoa',
      'documento',
      'nome',
      'nomeFantasia',
      'email',
      'tipoCliente',
      'situacaoTributaria',
      'tipoEmpresa',
      'classeCliente',
      'inscricaoEstadual',
      'isentoIE',
      'inscricaoMunicipal',
      'isentoIM',
      'suframa',
      'isentoSuframa',
      'cep',
      'endereco',
      'numero',
      'complemento',
      'bairro',
      'cidade',
      'uf',
      'pais',
      'contatos',
      'enderecoCobrancaIgual',
      'endercobr',
      'numerocobr',
      'complementocobr',
      'bairrocobr',
      'cidadecobr',
      'ufcobr',
      'cepcobr',
      'referenciacobr',
    ];

    const financialFields = [
      'limiteCredito',
      'credito',
      'classePagamento',
      'aceitaAtraso',
      'diasAtraso',
      'icms',
      'faixaFinanceira',
      'banco',
      'formaPagamento',
    ];

    const commercialFields = [
      'vendedores_list',
      'acrescimo',
      'desconto',
      'precoVenda',
      'kickback',
      'descontoAplicado',
      'benmd',
      'habilitarLocalEntrega',
      'obs',
    ];

    const deliveryFields = [
      'tipoPessoaEntrega', 'nomeEntrega', 'emailEntrega',
      'cepEntrega', 'enderecoEntrega', 'numeroEntrega', 'complementoEntrega',
      'referenciaEntrega', 'bairroEntrega', 'cidadeEntrega', 'ufEntrega',
      'paisEntrega', 'iestEntrega', 'imunEntrega', 'suframaEntrega',
    ];

    if (registrationFields.includes(field)) return 'registration';
    if (financialFields.includes(field)) return 'financial';
    if (commercialFields.includes(field)) return 'commercial';
    if (deliveryFields.includes(field)) return 'delivery';

    return 'registration'; // default
  };

  // Retorna os campos obrigatórios de uma aba (para validação ao trocar de aba)
  const getFieldsForTab = (tab: string): string[] => {
    const registrationFields = [
      'tipoPessoa', 'documento', 'nome', 'tipoCliente', 'situacaoTributaria',
      'tipoEmpresa', 'classeCliente', 'cep', 'endereco', 'numero', 'bairro', 'cidade', 'uf', 'pais',
      'inscricaoEstadual', 'inscricaoMunicipal', 'suframa',
      'endercobr', 'numerocobr', 'bairrocobr', 'cidadecobr', 'ufcobr',
    ];
    const financialFields = ['banco', 'icms'];
    const commercialFields = ['vendedores_list', 'precoVenda'];
    if (tab === 'registration') return registrationFields;
    if (tab === 'financial') return financialFields;
    if (tab === 'commercial') return commercialFields;
    return [];
  };

  // Ao trocar de aba, valida os campos da aba atual e pergunta se quer prosseguir
  const handleTabChange = async (newTab: string) => {
    if (somenteLeitura) {
      setActiveTab(newTab);
      return;
    }
    // Força validação dos campos da aba atual
    const fieldsToValidate = getFieldsForTab(activeTab);
    const isValid = await trigger(fieldsToValidate as any);

    if (!isValid) {
      // Guarda a aba destino e mostra modal de confirmação
      setAbaPendente(newTab);
      setModalConfirmAba(true);
      return;
    }

    setActiveTab(newTab);
  };

  // Formata mensagem de erro de forma mais amigável
  const formatErrorMessage = (message: string): string => {
    // Traduz mensagens comuns do Zod
    if (message.includes('Invalid enum value')) {
      const match = message.match(/Expected (.+), received '(.+)'/);
      if (match) {
        const expected = match[1].replace(/'/g, '');
        const received = match[2];
        return `Valor "${received}" é inválido. Escolha entre: ${expected}`;
      }
    }

    if (message.includes('String must contain at least')) {
      return 'Campo obrigatório';
    }

    if (message === 'Required') {
      return 'Campo obrigatório';
    }

    if (message.includes('Expected')) {
      return 'Campo obrigatório';
    }

    return message;
  };

  // Helper para traduzir nomes de campos
  const getFieldLabel = (field: string): string => {
    const labels: Record<string, string> = {
      nome: 'Nome/Razão Social',
      documento: 'CPF/CNPJ',
      email: 'E-mail',
      classePagamento: 'Classe de Pagamento',
      tipoPessoa: 'Tipo de Pessoa',
      tipoCliente: 'Tipo de Cliente',
      situacaoTributaria: 'Situação Tributária',
      tipoEmpresa: 'Tipo de Empresa',
      inscricaoEstadual: 'Inscrição Estadual',
      inscricaoMunicipal: 'Inscrição Municipal',
      cep: 'CEP',
      endereco: 'Endereço',
      bairro: 'Bairro',
      cidade: 'Cidade',
      uf: 'UF',
      limiteCredito: 'Limite de Crédito',
      credito: 'Crédito',
      icms: 'ICMS',
      faixaFinanceira: 'Faixa Financeira',
      banco: 'Banco',
      formaPagamento: 'Forma de Pagamento',
    };
    return labels[field] || field;
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'registration':
        return <RegistrationTab />;
      case 'financial':
        return <FinancialTab />;
      case 'commercial':
        return <CommercialTab />;
      case 'delivery':
        return <DeliveryTab />;
      default:
        return null;
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-center items-center px-4">
      <div className="bg-white dark:bg-zinc-900 rounded-lg shadow-lg w-full max-w-[calc(100vw-2rem)] h-[calc(100vh-2rem)] flex flex-col overflow-hidden">
        <FormProvider {...methods}>
          {/* Cabeçalho */}
          <div className="flex-shrink-0">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-zinc-800">
              <h4 className="text-lg font-bold text-blue-600 dark:text-blue-300">
                {somenteLeitura
                  ? `Cliente: ${clientToEdit?.codcli ?? ''} (somente consulta)`
                  : isEditing
                  ? `Editar Cliente: ${clientToEdit?.codcli ?? gatekeeperEditInfo?.id ?? ''}`
                  : 'Cadastrar Novo Cliente'}
              </h4>
              <button
                onClick={onClose}
                className="text-gray-500 dark:text-gray-300 hover:text-red-500"
                disabled={isSubmitting}
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Modal de confirmação ao trocar aba com campos pendentes */}
          <ConfirmationModal
            isOpen={modalConfirmAba}
            onClose={() => {
              setModalConfirmAba(false);
              setAbaPendente(null);
            }}
            onConfirm={() => {
              setModalConfirmAba(false);
              if (abaPendente) {
                setActiveTab(abaPendente);
                setAbaPendente(null);
              }
            }}
            title="Campos obrigatórios pendentes"
            message={`Existem campos obrigatórios não preenchidos na aba "${tabs.find((t) => t.key === activeTab)?.name || activeTab}". Deseja prosseguir mesmo assim?`}
            type="warning"
            confirmText="Prosseguir"
            cancelText="Voltar e corrigir"
          />

          {/* Gatekeeper Alert Modal */}
          <Dialog
            open={showGatekeeperModal}
            onOpenChange={(open) => {
              if (!open) {
                setShowGatekeeperModal(false);
                // Se tem match como CLIENTE, fechar form (não pode criar duplicado)
                // Se match é só FORNECEDOR/TRANSPORTADORA, permite continuar
                if (matches.some(m => m.type === 'CLIENTE')) {
                  onClose();
                }
              }
            }}
          >
            <DialogContent
              className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col bg-white dark:bg-zinc-900"
              onInteractOutside={(e) => e.preventDefault()}
              onEscapeKeyDown={(e) => e.preventDefault()}
            >
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
                  <AlertTriangle className="h-5 w-5" />
                  Documento Duplicado
                </DialogTitle>
                <DialogDescription>
                  Encontramos {matches.length}{' '}
                  {matches.length === 1 ? 'registro' : 'registros'} com este
                  CPF/CNPJ no sistema.
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto py-4">
                <div className="space-y-3">
                  {matches.map((match, idx) => (
                    <div
                      key={idx}
                      className="border-2 border-blue-200 dark:border-blue-800 rounded-lg p-4 bg-blue-50 dark:bg-blue-950/30 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-2">
                            <span className="inline-block bg-blue-600 dark:bg-blue-700 text-white text-xs font-semibold px-3 py-1 rounded-full">
                              {match.type}
                            </span>
                            <span className="text-sm text-gray-500 dark:text-gray-400">
                              ID: {match.id}
                            </span>
                          </div>
                          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                            {match.name}
                          </h3>
                          <p className="text-sm text-gray-600 dark:text-gray-400">
                            Documento: {match.doc}
                          </p>
                        </div>

                        <Button
                          variant="default"
                          size="sm"
                          onClick={async () => {
                            if (match.type === 'CLIENTE') {
                              try {
                                setIsLoadingData(true);
                                const fullCliente = await getCliente(match.id);

                                // Parse contatos (com normalização de tipos antigos)
                                let contatosParsed: any[] = [];
                                let pessoasContatoParsed: any[] = [];
                                let vendedoresParsed: any[] = [];
                                try {
                                  const parsed = fullCliente.contato
                                    ? JSON.parse(fullCliente.contato)
                                    : null;

                                  if (parsed) {
                                    if (parsed.telefones || parsed.pessoas || parsed.vendedores) {
                                      contatosParsed = (parsed.telefones || []).map((c: any) => ({ ...c, type: c.type === 'phone' ? 'celular' : c.type }));
                                      pessoasContatoParsed = parsed.pessoas || [];
                                      vendedoresParsed = parsed.vendedores || [];
                                    } else if (Array.isArray(parsed)) {
                                      contatosParsed = parsed.map((c: any) => ({ ...c, type: c.type === 'phone' ? 'celular' : c.type }));
                                    }
                                  }
                                } catch {
                                  contatosParsed = [];
                                  pessoasContatoParsed = [];
                                  vendedoresParsed = [];
                                }

                                reset({
                                  tipoPessoa:
                                    (fullCliente.tipo as 'F' | 'J' | 'E') ||
                                    'J',
                                  documento: fullCliente.cpfcgc || '',
                                  nome: (fullCliente.nome || '')
                                    .trim()
                                    .substring(0, 40),
                                  nomeFantasia: (fullCliente.nomefant || '')
                                    .trim()
                                    .substring(0, 30),
                                  tipoCliente:
                                    (String(fullCliente.tipocliente || '').trim() as 'R' | 'F' | 'L' | 'S' | 'X') || null,
                                  situacaoTributaria: fullCliente.sit_tributaria
                                    ? (String(fullCliente.sit_tributaria).trim() as '1' | '2' | '3' | '4')
                                    : null,
                                  tipoEmpresa:
                                    (String(fullCliente.tipoemp || '').trim() as
                  | 'EPP' | 'EP' | 'EF' | 'ME' | 'NL' | 'PF'
                  | 'MEI' | 'EI' | 'LTDA' | 'SLU' | 'S/S' | 'S/A' | 'MGP') || null,
                                  inscricaoEstadual:
                                    fullCliente.iest === 'ISENTO'
                                      ? 'ISENTO'
                                      : fullCliente.iest,
                                  isentoIE: fullCliente.iest === 'ISENTO',
                                  inscricaoMunicipal:
                                    fullCliente.imun === 'ISENTO'
                                      ? 'ISENTO'
                                      : fullCliente.imun,
                                  isentoIM: fullCliente.imun === 'ISENTO',
                                  suframa:
                                    fullCliente.isuframa === 'ISENTO'
                                      ? 'ISENTO'
                                      : fullCliente.isuframa,
                                  isentoSuframa:
                                    fullCliente.isuframa === 'ISENTO',
                                  cep: fullCliente.cep || '',
                                  endereco: fullCliente.ender || '',
                                  bairro: fullCliente.bairro || '',
                                  cidade: fullCliente.cidade || '',
                                  uf: fullCliente.uf || '',
                                  numero: fullCliente.numero || '',
                                  complemento: fullCliente.complemento || '',
                                  pais: Number(fullCliente.codpais) || 1058, // ✅ CORRIGIDO: Number()
                                  limiteCredito: String(fullCliente.limite || '0'),
                                  classeCliente: String(fullCliente.codcc || '').trim(),
                                  classePagamento:
                                    (fullCliente.claspgto as 'A' | 'B' | 'C' | 'X') || 'A',
                                  // Dados Financeiros
                                  credito: fullCliente.status === '1' || fullCliente.status === 'S' ? 'S' : 'N',
                                  aceitaAtraso: (fullCliente.atraso || 0) > 0,
                                  diasAtraso: String(fullCliente.atraso || '0'),
                                  icms: (fullCliente.icms as 'S' | 'N') || 'N',
                                  faixaFinanceira: fullCliente.faixafin || '',
                                  // Banco lido com offset +1 (convenção do Delphi)
              banco: (fullCliente.banco == null || String(fullCliente.banco).trim() === '') ? undefined : Number(fullCliente.banco) + 1,
                                  formaPagamento: fullCliente.formaPagamento || '',
                                  // Endereço de cobrança
                                  enderecoCobrancaIgual:
                                    typeof fullCliente.cobrancaIgual === 'boolean'
                                      ? fullCliente.cobrancaIgual
                                      : (fullCliente.ender === fullCliente.endercobr &&
                                         fullCliente.cep === fullCliente.cepcobr),
                                  endercobr: fullCliente.endercobr || '',
                                  numerocobr: fullCliente.numerocobr || '',
                                  bairrocobr: fullCliente.bairrocobr || '',
                                  cidadecobr: fullCliente.cidadecobr || '',
                                  ufcobr: fullCliente.ufcobr || '',
                                  cepcobr: fullCliente.cepcobr || '',
                                  complementocobr: fullCliente.complementocobr || '',
                                  referenciacobr: fullCliente.referenciacobr || '',
                                  // Dados de entrega
                                  tipoPessoaEntrega: fullCliente.tipoPessoaEntrega || 'F',
                                  nomeEntrega: fullCliente.nomeEntrega || '',
                                  emailEntrega: fullCliente.emailEntrega || '',
                                  cepEntrega: fullCliente.cepEntrega || '',
                                  enderecoEntrega: fullCliente.enderecoEntrega || '',
                                  numeroEntrega: fullCliente.numeroEntrega || '',
                                  complementoEntrega: fullCliente.complementoEntrega || '',
                                  referenciaEntrega: fullCliente.referenciaEntrega || '',
                                  bairroEntrega: fullCliente.bairroEntrega || '',
                                  cidadeEntrega: fullCliente.cidadeEntrega || '',
                                  ufEntrega: fullCliente.ufEntrega || '',
                                  paisEntrega: fullCliente.paisEntrega || '',
                                  iestEntrega: fullCliente.iestEntrega || '',
                                  imunEntrega: fullCliente.imunEntrega || '',
                                  suframaEntrega: fullCliente.suframaEntrega || '',
                                  habilitarLocalEntrega: fullCliente.local_entrega === 'S' || fullCliente.local_entrega === '1' ? '1' : '0',
                                  acrescimo: String(fullCliente.acrescimo || 0),
                                  desconto: String(fullCliente.desconto || 0),
                                  precoVendaKickback: (Number(fullCliente.kickback) || 0) >= 1,
                                  precoVenda: String(fullCliente.prvenda ?? '0'),
                                  // Bloquear Preço de Venda (coluna bloquear_preco 'S'/'N')
                                  benmd: fullCliente.bloquear_preco === 'S' ? 'S' : 'N',
                                  // Hab. Suframa (coluna habilitasuframa 'S'/'N')
                                  habilitasuframa: fullCliente.habilitasuframa === 'S' ? 'S' : 'N',
                                  // Ponto de referência principal (coluna referencia)
                                  referencia: fullCliente.referencia || '',
                                  obs: (fullCliente.obs || '').substring(
                                    0,
                                    500,
                                  ),
                                  contatos: contatosParsed,
                                  pessoasContato: pessoasContatoParsed,
                                  vendedores_list:
                                    vendedoresParsed.length > 0
                                      ? vendedoresParsed
                                      : fullCliente.vendedores_list &&
                                        fullCliente.vendedores_list.length > 0
                                      ? fullCliente.vendedores_list
                                      : fullCliente.codvend
                                      ? [{ sellerId: fullCliente.codvend, segmentoId: '' }]
                                      : [],
                                });

                                setShowGatekeeperModal(false);
                                setEditandoViaGatekeeper(true);
                                setGatekeeperEditInfo({ id: String(fullCliente.codcli ?? match.id), nome: fullCliente.nome || '' });
                                toast.success(`Editando: ${fullCliente.nome}`);
                              } catch (error) {
                                console.error('Error loading client:', error);
                                toast.error('Erro ao carregar dados');
                              } finally {
                                setIsLoadingData(false);
                              }
                            } else if (match.type === 'FORNECEDOR') {
                              // Aproveita o cadastro do fornecedor no novo cliente
                              await aproveitarFornecedor(match.id);
                            } else {
                              // Transportadora: abre o cadastro correspondente
                              window.open(
                                `/admin/cadastros/transportadoras?edit=${match.id}`,
                                '_blank',
                              );
                              setShowGatekeeperModal(false);
                            }
                          }}
                        >
                          {match.type === 'CLIENTE'
                            ? 'Editar'
                            : match.type === 'FORNECEDOR'
                            ? 'Aproveitar dados'
                            : 'Abrir'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <DialogFooter className="flex gap-2">
                <Button
                  variant="destructive"
                  onClick={() => {
                    setShowGatekeeperModal(false);
                    onClose();
                  }}
                  className="bg-red-600 hover:bg-red-700 text-white dark:bg-red-700 dark:hover:bg-red-800"
                >
                  Cancelar e Sair
                </Button>
                {!matches.some(m => m.type === 'CLIENTE') && (
                  <Button
                    variant="default"
                    onClick={() => {
                      setShowGatekeeperModal(false);
                    }}
                    className="bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-700 dark:hover:bg-blue-800"
                  >
                    Continuar Cadastro
                  </Button>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Conteúdo com scroll */}
          <div className="flex-grow overflow-y-auto bg-gray-50 dark:bg-zinc-900">
            <div className="p-4">
              <div className="shadow-md rounded-lg w-full p-6 bg-white dark:bg-zinc-800">
                <TabNavigation
                  tabs={tabs}
                  activeTab={activeTab}
                  setActiveTab={handleTabChange}
                />
                <div className="mt-4">
                  {isLoadingData ? (
                    <div className="flex justify-center items-center h-64">
                      <Carregamento />
                    </div>
                  ) : (
                    <>
                      {somenteLeitura ? (
                        <fieldset disabled className="contents">
                          {renderTabContent()}
                        </fieldset>
                      ) : (
                        renderTabContent()
                      )}
                      {/* Mostrar erros do campo ativo */}
                      {Object.keys(errors).length > 0 && (
                        <div className="mt-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md">
                          <p className="text-sm font-semibold text-red-800 dark:text-red-300 mb-2">
                            ⚠️ Campos com erro nesta aba:
                          </p>
                          <ul className="text-sm text-red-700 dark:text-red-400 space-y-1">
                            {Object.entries(errors)
                              .filter(([field]) => {
                                const fieldTab = getTabForField(field);
                                return fieldTab === activeTab;
                              })
                              .map(([field, error]) => (
                                <li
                                  key={field}
                                  className="flex items-start gap-2"
                                >
                                  <span className="text-red-500">•</span>
                                  <span>
                                    <strong>{getFieldLabel(field)}:</strong>{' '}
                                    {formatErrorMessage(
                                      error?.message || 'Valor inválido',
                                    )}
                                  </span>
                                </li>
                              ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Rodapé */}
          <div className="flex-shrink-0 border-t border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-zinc-800 p-6">
            {somenteLeitura ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-md text-sm bg-gray-200 hover:bg-gray-300 dark:bg-zinc-700 dark:hover:bg-zinc-600"
                >
                  Fechar
                </button>
              </div>
            ) : (
              <FormFooter
                onSubmit={handleFormSubmit}
                onClear={() => reset()}
                isSaving={isSubmitting}
                hasChanges={true}
                submitText={isEditing ? 'Salvar Alterações' : 'Cadastrar'}
              />
            )}
          </div>
        </FormProvider>

        {/* Confirmação antes de salvar */}
        {ConfirmacaoSalvarModal}
      </div>
    </div>
  );
}

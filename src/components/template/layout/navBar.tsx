import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import logo from '../../../../public/images/logo1Branco.webp';
import logo2 from '../../../../public/images/logo2Branco.webp';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface ThirdLevelItem {
  name: string;
  href: string;
  openInNewTab?: boolean;
  /** Tela solta por filial: abre `${linkFilial}/${codigo da filial logada}` em nova aba. */
  linkFilial?: string;
}

interface SubMenuItem {
  name: string;
  href?: string;
  icon: React.ElementType;
  hasSubmenu?: boolean;
  subMenuItems?: ThirdLevelItem[];
  openInNewTab?: boolean;
  /** Tela solta por filial: abre `${linkFilial}/${codigo da filial logada}` em nova aba. */
  linkFilial?: string;
}

interface MenuItem {
  name: string;
  href?: string;
  icon?: React.ElementType;
  subItems?: SubMenuItem[];
}

export interface MenuSection {
  titulo: string;
  items: MenuItem[];
}

interface MenuProps {
  menus: MenuSection[];
  ampliar?: boolean;
  setTelaMudou?: (arg0: string) => void;
  exibirLogo?: boolean;
  tela: string;
  readonly handleAmpliar: (arg0: boolean) => void;
}

const NavBar = ({
  menus = [],
  ampliar = false,
  setTelaMudou,
  exibirLogo,
  tela,
  handleAmpliar,
}: MenuProps) => {
  const [openSubMenus, setOpenSubMenus] = useState<{ [key: string]: boolean }>(
    () => {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('open_submenus');
        return saved ? JSON.parse(saved) : {};
      }
      return {};
    },
  );

  const [ampliar2, setAmpliar2] = useState(ampliar);

  // Código de cada filial (MANAUS → 1...), para os links das telas soltas.
  // A filial logada vem do cookie filial_melo (só o nome).
  const [codigosFiliais, setCodigosFiliais] = useState<Record<string, number>>({});
  useEffect(() => {
    fetch('/api/pedidos/tv/filiais', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const m: Record<string, number> = {};
        for (const f of d?.filiais ?? []) m[String(f.nome_filial).toUpperCase()] = Number(f.codigo_filial);
        setCodigosFiliais(m);
      })
      .catch(() => { /* sem o código, o link abre a tela com escolha de filial */ });
  }, []);
  const hrefFilial = (base: string) => {
    let nome = '';
    if (typeof document !== 'undefined') {
      const c = document.cookie.split('; ').find((x) => x.startsWith('filial_melo='));
      nome = c ? decodeURIComponent(c.split('=')[1]).toUpperCase() : '';
    }
    const cod = codigosFiliais[nome];
    return cod ? `${base}/${cod}` : base;
  };

  useEffect(() => {
    setAmpliar2(ampliar);
  }, [ampliar]);

  useEffect(() => {
    localStorage.setItem('open_submenus', JSON.stringify(openSubMenus));
  }, [openSubMenus]);

  useEffect(() => {
    if (!ampliar2) {
      setOpenSubMenus({});
      localStorage.removeItem('open_submenus');
    }
  }, [ampliar2]);

  // Chave do grupo de 3º nível no estado de abertos (ex.: "Cadastro>Produtos").
  const chaveGrupo = (item: MenuItem, sub: SubMenuItem) => `${item.name}>${sub.name}`;
  const grupoAtivo = (sub: SubMenuItem) => sub.subMenuItems?.some((t) => t.href === tela) ?? false;

  const isItemActive = (item: MenuItem): boolean => {
    if (item.href && tela === item.href) return true;
    return item.subItems?.some((sub) => tela === sub.href || grupoAtivo(sub)) ?? false;
  };

  // Abrir a tela de um grupo (link, F5): já mostra o menu e o grupo dela abertos.
  useEffect(() => {
    if (!ampliar2 || !tela) return;
    for (const secao of menus) {
      for (const item of secao.items) {
        for (const sub of item.subItems ?? []) {
          if (grupoAtivo(sub)) {
            const k = chaveGrupo(item, sub);
            setOpenSubMenus((prev) => (prev[item.name] && prev[k] ? prev : { ...prev, [item.name]: true, [k]: true }));
            return;
          }
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tela, menus, ampliar2]);

  const handleClickItem = (item: MenuItem) => {
    if (!item.href && item.subItems) {
      if (!ampliar2) {
        setAmpliar2(true);
        handleAmpliar(true);
      }
      setOpenSubMenus((prev) => ({
        ...prev,
        [item.name]: !prev[item.name],
      }));
    } else if (item.href) {
      setTelaMudou?.(item.href);
    }
  };

  return (
    <nav className="flex-shrink-0 flex flex-col bg-gray-100 dark:bg-gray-800 items-center gap-0 h-screen overflow-hidden">
      <TooltipProvider>
        <div
          className={`flex flex-col justify-start items-center bg-background ${
            ampliar2 ? 'w-56' : 'w-12'
          } duration-300 h-full`}
        >
          {exibirLogo && (
            <div className="border-b border-gray-300 bg-[#347AB6] dark:bg-[#1f517c] flex justify-center items-center w-full h-20 flex-shrink-0">
              <Link
                href="#"
                prefetch={false}
                className="flex h-full w-full justify-center items-center"
              >
                {/* CONTÊINER COM TAMANHO FIXO (sem classes de width/height que conflitam) */}
                <div
                  style={{
                    position: 'relative',
                    width: ampliar2 ? 120 : 40, // largura numérica
                    height: ampliar2 ? 50 : 40, // altura numérica
                  }}
                  className="transition duration-1000 flex justify-center items-center mx-auto"
                >
                  <Image
                    src={ampliar2 ? logo : logo2}
                    alt="Logo"
                    fill
                    sizes="(max-width: 1024px) 120px, 160px"
                    style={{ objectFit: 'contain' }}
                    priority
                  />
                  <span className="sr-only">Logo do projeto</span>
                </div>
              </Link>
            </div>
          )}

          <div className="flex-1 overflow-y-auto overflow-x-hidden w-full pb-24">
            {menus.map((menuSection, index) => (
              <div key={index} className="w-full">
                <div className="w-full flex flex-col items-start border-b border-dashed border-gray-400">
                  {menuSection.items.map((item) => {
                    const ativo = isItemActive(item);

                    return (
                      <div key={item.name} className="w-full">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div className="flex w-full">
                              <div
                                className={`w-full flex ${
                                  ampliar2
                                    ? 'justify-start pl-4'
                                    : 'justify-center'
                                }`}
                              >
                                <Link
                                  href={item.href || '#'}
                                  onClick={(e) => {
                                    if (!item.href || item.subItems?.length) {
                                      e.preventDefault();
                                    }
                                    //  e.preventDefault();
                                    handleClickItem(item);
                                  }}
                                  className={`flex ${
                                    ampliar2 ? 'w-full' : 'w-auto'
                                  } items-center px-4 py-2 rounded-md transition-colors ${
                                    ativo
                                      ? 'text-[#347AB6] dark:text-cyan-300 font-bold'
                                      : 'text-black dark:text-slate-50 hover:text-orange-600 dark:hover:text-orange-400'
                                  }`}
                                >
                                  {item.icon && (
                                    <item.icon className="h-6 w-5 transition-all" />
                                  )}
                                  {ampliar2 && (
                                    <span className="w-28 ml-1 text-xs flex items-center">
                                      {item.subItems?.length ? (
                                        <div className="flex items-center">
                                          <div className="mr-2">
                                            {item.name}
                                          </div>
                                        </div>
                                      ) : (
                                        item.name
                                      )}
                                    </span>
                                  )}
                                  {ampliar2 && item.subItems?.length ? (
                                    <div>
                                      {openSubMenus[item.name] ? (
                                        <ChevronUp size={14} />
                                      ) : (
                                        <ChevronDown size={14} />
                                      )}
                                    </div>
                                  ) : null}
                                </Link>
                              </div>
                            </div>
                          </TooltipTrigger>

                          <TooltipContent
                            side="right"
                            className={`${
                              ampliar2 && 'hidden'
                            } text-white bg-[#347AB6]`}
                          >
                            {item.subItems?.length ? (
                              <div className="flex items-center">
                                <span className="mr-2">{item.name}</span>
                                <ChevronDown size={16} />
                              </div>
                            ) : (
                              item.name
                            )}
                          </TooltipContent>
                        </Tooltip>

                        {/* Submenus */}
                        {item.subItems && openSubMenus[item.name] && (
                          <div className="ml-6 mt-0 text-xs flex flex-col space-y-2">
                            {item.subItems.map((sub) => {
                              const subAtivo = tela === sub.href;

                              // Grupo de 3º nível: expande ABAIXO, como o 1º nível (antes abria ao lado).
                              if (sub.hasSubmenu && sub.subMenuItems) {
                                const k = chaveGrupo(item, sub);
                                const aberto = !!openSubMenus[k];
                                const ativoGrupo = grupoAtivo(sub);
                                return (
                                  <div key={sub.name} className="flex flex-col">
                                    <button
                                      type="button"
                                      onClick={() => setOpenSubMenus((prev) => ({ ...prev, [k]: !prev[k] }))}
                                      aria-expanded={aberto}
                                      className={`flex items-center px-10 py-1 w-full text-left transition-colors ${
                                        ativoGrupo
                                          ? 'text-[#347AB6] dark:text-cyan-300 font-semibold'
                                          : 'text-black dark:text-slate-50 hover:text-orange-600 dark:hover:text-orange-300'
                                      }`}
                                    >
                                      <sub.icon className="w-4 h-4 mr-2 shrink-0" />
                                      <span className="flex-1">{sub.name}</span>
                                      {aberto ? <ChevronUp className="w-3 h-3 ml-1 mr-2 shrink-0" /> : <ChevronDown className="w-3 h-3 ml-1 mr-2 shrink-0" />}
                                    </button>
                                    {aberto && (
                                      <div
                                        className="mt-1 mb-1 flex flex-col space-y-1.5 border-l border-gray-300 dark:border-gray-600 pl-3"
                                        style={{ marginLeft: '3.4rem' }}
                                      >
                                        {sub.subMenuItems.map((terceiro) => {
                                          const ativo3 = tela === terceiro.href;
                                          const novaAba3 = !!(terceiro.openInNewTab || terceiro.linkFilial);
                                          return (
                                            <Link
                                              key={terceiro.href}
                                              href={terceiro.linkFilial ? hrefFilial(terceiro.linkFilial) : terceiro.href}
                                              target={novaAba3 ? '_blank' : undefined}
                                              rel={novaAba3 ? 'noopener noreferrer' : undefined}
                                              onClick={() => { if (!novaAba3) setTelaMudou?.(terceiro.href); }}
                                              className={`py-0.5 pr-2 transition-colors ${
                                                ativo3
                                                  ? 'text-[#347AB6] dark:text-cyan-300 font-semibold'
                                                  : 'text-black dark:text-slate-50 hover:text-orange-600 dark:hover:text-orange-300'
                                              }`}
                                            >
                                              {terceiro.name}
                                            </Link>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              }

                              // Submenu normal (sem 3º nível)
                              return (
                                <Link
                                  key={sub.name}
                                  href={sub.linkFilial ? hrefFilial(sub.linkFilial) : sub.href || '#'}
                                  target={sub.openInNewTab || sub.linkFilial ? '_blank' : undefined}
                                  rel={sub.openInNewTab || sub.linkFilial ? 'noopener noreferrer' : undefined}
                                  onClick={(e) => {
                                    if (sub.openInNewTab || sub.linkFilial) {
                                      // Não atualiza o estado interno, apenas abre em nova aba
                                      return;
                                    }
                                    if (sub.href) setTelaMudou?.(sub.href);
                                  }}
                                  className={`flex items-center px-10 py-1 transition-colors ${
                                    subAtivo
                                      ? 'text-[#347AB6] dark:text-cyan-300 font-semibold'
                                      : 'text-black dark:text-slate-50 hover:text-orange-600 dark:hover:text-orange-300'
                                  }`}
                                >
                                  <sub.icon className="w-4 h-4 mr-2" />
                                  {sub.name}
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </TooltipProvider>
    </nav>
  );
};

export default NavBar;

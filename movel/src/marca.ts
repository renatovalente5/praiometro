// A marca A · Arco na app: as mesmas cores do pacote (02-Cores/tokens.json) e do site.
import { useColorScheme } from 'react-native';

export type Cor = 'verde' | 'amarelo' | 'vermelho';

const claro = {
  escuro: false,
  fundo: '#F3F7FA',        // Espuma
  carta: '#FFFFFF',
  carta2: '#EAF3F8',       // Céu
  borda: '#DCE6ED',
  tinta: '#0E1B24',
  tinta2: '#44586A',
  tinta3: '#56697A',
  marca: '#0B3954',        // Mar fundo
  sobreMarca: '#FFFFFF',
  sol: '#FFB000',
  dialOn: '#0B3954',
  dialOff: 'rgba(11,57,84,0.14)',
  perigoFundo: '#FBE3E0',
  perigo: '#8F1F17',
  capsula: 'rgba(255,255,255,0.92)',
  capsulaOn: '#E6EEF3',
  ver: {
    verde: { palavra: '#8A5300', fundo: '#FFF3D3', icone: '#B87400', sol: '#FFB000' },
    amarelo: { palavra: '#6B5524', fundo: '#F5ECD8', icone: '#8C7440', sol: '#E7CF9C' },
    vermelho: { palavra: '#475869', fundo: '#E8EEF3', icone: '#5E7183', sol: '#9AABBB' },
  },
};

const escuro: typeof claro = {
  escuro: true,
  fundo: '#061620',        // Noite
  carta: '#0D2330',
  carta2: '#123044',
  borda: '#1E3A4C',
  tinta: '#EAF3F8',
  tinta2: '#A9BFCD',
  tinta3: '#8FA6B5',
  marca: '#9FD3EE',
  sobreMarca: '#061620',
  sol: '#FFB000',
  dialOn: '#FFFFFF',
  dialOff: 'rgba(255,255,255,0.2)',
  perigoFundo: '#3A1714',
  perigo: '#FFB4AB',
  capsula: 'rgba(13,35,48,0.92)',
  capsulaOn: '#123044',
  ver: {
    verde: { palavra: '#FFC23D', fundo: '#2A210E', icone: '#FFC23D', sol: '#FFB000' },
    amarelo: { palavra: '#E3CC98', fundo: '#262119', icone: '#E3CC98', sol: '#D9C08A' },
    vermelho: { palavra: '#B7C6D3', fundo: '#1A2632', icone: '#B7C6D3', sol: '#7F93A5' },
  },
};

export type Tema = typeof claro;

export function useTema(): Tema {
  return useColorScheme() === 'dark' ? escuro : claro;
}

export const LETRA = {
  medium: 'Onest-Medium',
  semibold: 'Onest-SemiBold',
  bold: 'Onest-Bold',
  extrabold: 'Onest-ExtraBold',
};

export const RAIO = { cartao: 28, grupo: 24, pilula: 16 };

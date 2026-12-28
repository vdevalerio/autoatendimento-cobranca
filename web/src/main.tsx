import { createRoot } from 'react-dom/client';
import { Admin } from './admin.tsx';
import { Atendente } from './atendente.tsx';
import { Chat } from './chat.tsx';
import { Sms } from './sms.tsx';
import './estilo.css';

const TELAS: Record<string, () => React.JSX.Element> = { '/atendente': Atendente, '/admin': Admin, '/sms': Sms };
const Tela = TELAS[location.pathname.replace(/\/$/, '')] ?? Chat;
createRoot(document.getElementById('raiz')!).render(<Tela />);

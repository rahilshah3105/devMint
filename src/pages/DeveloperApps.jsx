import {
  ExternalLink,
  ClipboardList,
  Type,
  KeyRound,
  Newspaper,
  Code,
  Users,
  Image as ImageIcon,
  Briefcase,
  Wallet,
  Building2,
} from 'lucide-react';
import { getAllApps } from '../mint-ui/all-apps';
import './ToolPage.css';

const ICONS = {
  code: <Code size={22} className="text-violet-400" />,
  password: <KeyRound size={22} className="text-emerald-400" />,
  tasks: <ClipboardList size={22} className="text-indigo-400" />,
  text: <Type size={22} className="text-blue-400" />,
  instagram: <Users size={22} className="text-pink-400" />,
  news: <Newspaper size={22} className="text-amber-400" />,
  image: <ImageIcon size={22} className="text-cyan-400" />,
  portfolio: <Briefcase size={22} className="text-blue-400" />,
  chintamani: <Users size={22} className="text-teal-400" />,
  salary: <Wallet size={22} className="text-sky-400" />,
  shree: <Building2 size={22} className="text-yellow-500" />,
};

const APPS = getAllApps().map((app) => ({
  ...app,
  icon: ICONS[app.iconKey] || <ExternalLink size={22} className="text-blue-400" />,
}));

export default function DeveloperApps() {
  return (
    <div className="tool-page h-full flex flex-col overflow-y-auto">
      <header className="tool-header border-b border-[var(--border-light)] pb-6 mb-6">
        <div>
          <h2>All Projects</h2>
          <p>Every active project in the workspace. Local links open the running dev servers; deployed links open the live sites.</p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" style={{ paddingBottom: '32px', marginTop: '5px' }}>
          {APPS.map((app, idx) => (
            <a
              key={idx}
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              className="developer-app-card"
            >
              <div className="developer-app-card-header">
                <div className="developer-app-card-header-left">
                  <div className="app-card-icon-wrapper">
                    {app.icon}
                  </div>
                  <div className="developer-app-card-title-group">
                    <span className="app-card-tag">
                      {app.tag}
                    </span>
                    <h3 className="developer-app-card-title">
                      {app.title}
                    </h3>
                  </div>
                </div>
                <ExternalLink size={16} className="developer-app-card-icon" />
              </div>

              <p className="developer-app-card-description">
                {app.description}
              </p>

            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

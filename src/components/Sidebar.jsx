import { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { 
  Code2, 
  FileJson, 
  Hash, 
  Terminal, 
  GitCompare, 
  Regex, 
  AlignLeft, 
  Lock,
  Link,
  Wrench,
  Moon,
  Sun,
  Palette,
  FileText,
  Key,
  Globe,
  Clock3,
  X,
  Braces,
  Binary,
  CaseSensitive,
  Timer,
  Database,
  Menu,
  Search,
  ChevronsLeft,
  ChevronsRight,
  Share2,
  ChevronDown,
  Info
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { SEO_BY_PATH } from '../utils/seo';
import './Sidebar.css';

const navGroups = [
  {
    title: "Editors & Formatters",
    items: [
      { name: "Code Formatter", path: "/formatter", icon: <AlignLeft size={18} /> },
      { name: "Multi-Lang Editor", path: "/editor", icon: <Code2 size={18} /> },
      { name: "Diff Checker", path: "/diff", icon: <GitCompare size={18} /> },
      { name: "Code Shrinker \\n", path: "/shrinker", icon: <FileJson size={18} /> },
      { name: "Code & Note Share", path: "/share", icon: <Share2 size={18} /> },
    ]
  },
  {
    title: "Converters & Encoders",
    items: [
      { name: "JSON to Types", path: "/json-types", icon: <FileJson size={18} /> },
      { name: "JSON Toolkit", path: "/json-toolkit", icon: <FileJson size={18} /> },
      { name: "JSON Compare", path: "/json-compare", icon: <GitCompare size={18} /> },
      { name: "Utility Tools", path: "/utility-tools", icon: <Binary size={18} /> },
      { name: "Base64 Converter", path: "/base64", icon: <Lock size={18} /> },
      { name: "URL Converter", path: "/url", icon: <Link size={18} /> },
      { name: "Color Converter", path: "/color", icon: <Palette size={18} /> },
      { name: "JWT Decoder", path: "/jwt", icon: <Lock size={18} /> },
      { name: "Base Converter", path: "/base-converter", icon: <Braces size={18} /> },
    ]
  },
  {
    title: "Generators & Utilities",
    items: [
      { name: "UUID Generator", path: "/uuid", icon: <Key size={18} /> },
      { name: "Hash Generator", path: "/hash", icon: <Hash size={18} /> },
      { name: "Lorem Ipsum", path: "/lorem", icon: <FileText size={18} /> },
      { name: "Timestamp Converter", path: "/timestamp", icon: <Clock3 size={18} /> },
      { name: "Regex Tester", path: "/regex", icon: <Regex size={18} /> },
      { name: "JSON Snippets", path: "/json-snippets", icon: <Database size={18} /> },
      { name: "String Utils", path: "/string-utils", icon: <CaseSensitive size={18} /> },
      { name: "Improve Prompts", path: "/improve-prompts", icon: <Wrench size={18} /> },
      { name: "API Test Cases", path: "/api-test-cases", icon: <Terminal size={18} /> },
      { name: "Mock Data", path: "/mock-data", icon: <Database size={18} /> },
      { name: "Schema Validator", path: "/json-schema-validator", icon: <FileJson size={18} /> },
      { name: "API Workbench", path: "/http-request-builder", icon: <Link size={18} /> },
      { name: "Unit Test Scaffold", path: "/unit-test-scaffold", icon: <Code2 size={18} /> },
      { name: "E2E Scenario Builder", path: "/e2e-scenario-builder", icon: <Regex size={18} /> },
      { name: "Log Analyzer", path: "/log-analyzer", icon: <FileText size={18} /> },
      { name: "Git PR Helper", path: "/git-pr-helper", icon: <GitCompare size={18} /> },
      { name: "Cron Explainer", path: "/cron", icon: <Timer size={18} /> },
      { name: "Remote Runner", path: "/remote-runner", icon: <Terminal size={18} /> },
    ]
  },
  {
    title: "Ecosystem",
    items: [
      { name: "Developer Apps", path: "/apps", icon: <Globe size={18} /> }
    ]
  }
];

export default function Sidebar({ isOpen, setIsOpen, onOpenSearch }) {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();

  const [collapsedGroups, setCollapsedGroups] = useState(() => {
    try {
      const saved = localStorage.getItem('sidebar_collapsed_groups');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const toggleGroup = (title) => {
    setCollapsedGroups(prev => {
      const next = { ...prev, [title]: !prev[title] };
      try {
        localStorage.setItem('sidebar_collapsed_groups', JSON.stringify(next));
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
      return next;
    });
  };

  // Auto-expand group of the active route
  useEffect(() => {
    const currentPath = location.pathname;
    const activeGroup = navGroups.find(g => g.items.some(item => item.path === currentPath));
    if (activeGroup && collapsedGroups[activeGroup.title]) {
      const timer = setTimeout(() => {
        setCollapsedGroups(prev => {
          const next = { ...prev, [activeGroup.title]: false };
          try {
            localStorage.setItem('sidebar_collapsed_groups', JSON.stringify(next));
          } catch (error) {
            console.error('Failed to save collapsed groups', error);
          }
          return next;
        });
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [location.pathname, collapsedGroups]);

  return (
    <aside className={`sidebar ${isOpen ? 'open' : 'closed'}`}>
      <div className="sidebar-header flex justify-between items-center">
        {/* Logo — hidden when sidebar is collapsed on desktop */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden', flex: 1, minWidth: 0 }}>
          <div className="logo-icon" style={{ flexShrink: 0 }}>
            <img src="/logo.png" alt="DevMint Logo" style={{ width: '26px', height: '26px', objectFit: 'contain', borderRadius: '4px' }} />
          </div>
          <div className="logo-text" style={{ overflow: 'hidden' }}>
            <h1 style={{color: 'var(--text-primary)'}}>DevMint</h1>
            <a
              href="https://mintkit.onrender.com/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: '0.72rem', color: 'var(--accent-primary)', fontWeight: 600 }}
              title="Open ToolTrove Hub"
            >
              ToolTrove Suite ↗
            </a>
          </div>
        </div>

        {/* Desktop toggle button — always visible on ≥768px, toggles open/close */}
        <button 
          className="sidebar-toggle-inner-btn"
          onClick={() => setIsOpen(o => !o)}
          title={isOpen ? 'Collapse sidebar' : 'Expand sidebar'}
        >
          {isOpen ? <ChevronsLeft size={18} /> : <ChevronsRight size={18} />}
        </button>

        {/* Mobile-only close button (X) — only shows on small screens when sidebar is open */}
        <button 
          className="sidebar-close-btn"
          onClick={() => setIsOpen(false)}
        >
          <X size={20} />
        </button>
      </div>
      
      <nav className="sidebar-nav custom-scrollbar">
        <div className="search-trigger-wrap">
          <button className="nav-link search-trigger-btn" onClick={onOpenSearch} title="Search features (Ctrl/Cmd + K)">
            <span className="nav-icon"><Search size={18} /></span>
            <span className="nav-name">Search</span>
            <span className="search-trigger-kbd">Ctrl/Cmd + K</span>
          </button>
        </div>

        {navGroups.map((group, idx) => {
          const isCollapsed = !!collapsedGroups[group.title];
          return (
            <div key={idx} className="nav-group">
              <h3 
                className="nav-group-title flex items-center justify-between cursor-pointer select-none" 
                onClick={() => toggleGroup(group.title)}
              >
                <span>{group.title}</span>
                {isOpen && (
                  <span className={`chevron-icon ${isCollapsed ? 'collapsed' : ''}`}>
                    <ChevronDown size={12} />
                  </span>
                )}
              </h3>
              {!isCollapsed && (
                <ul className="nav-list">
                  {group.items.map((item, itemIdx) => (
                    <li key={itemIdx} className="nav-item-relative">
                      <NavLink 
                        to={item.path} 
                        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                        onClick={() => {
                          if (window.innerWidth < 768) setIsOpen(false);
                        }}
                        title={!isOpen ? item.name : undefined}
                      >
                        <span className="nav-icon">{item.icon}</span>
                        <span className="nav-name">{item.name}</span>
                      </NavLink>
                      {isOpen && (
                        <div className="nav-info-tooltip-wrapper">
                          <button 
                            className="nav-info-btn"
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            aria-label={`${item.name} info`}
                          >
                            <Info size={14} />
                          </button>
                          <div className="nav-info-tooltip">
                            {SEO_BY_PATH[item.path]?.description || "Developer tool for utility workflows."}
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
      
      <div className="sidebar-footer flex justify-between items-center px-6 py-4 border-t border-[rgba(128,128,128,0.1)]">
        <span className="text-xs text-[var(--text-muted)] font-medium">Built for Developers</span>
        <button 
          onClick={toggleTheme} 
          className="p-2 rounded-full hover:bg-[rgba(128,128,128,0.1)] text-[var(--text-secondary)] transition-colors"
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>
    </aside>
  );
}

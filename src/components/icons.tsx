import type { FC } from "hono/jsx";
import {
  ArrowUpRight as LArrowUpRight,
  ChartColumn as LBarChart,
  Check as LCheck,
  ChevronLeft as LChevronLeft,
  ChevronRight as LChevronRight,
  Code as LCode,
  Copy as LCopy,
  Database as LDatabase,
  Download as LDownload,
  Eye as LEye,
  EyeOff as LEyeOff,
  File as LFile,
  FileText as LFileText,
  Globe as LGlobe,
  Image as LImage,
  Images as LImages,
  Inbox as LInbox,
  LayoutDashboard as LLayoutDashboard,
  Link as LLink,
  Lock as LLock,
  MapPin as LMapPin,
  Menu as LMenu,
  Pencil as LPencil,
  Plus as LPlus,
  RotateCcw as LRotate,
  Search as LSearch,
  Trash2 as LTrash,
  TrendingDown as LTrendingDown,
  TrendingUp as LTrendingUp,
  Vote as LVote,
  X as LX,
} from "lucide-static";

function sizedSvg(svg: string, size: number): string {
  return svg.replace(/width="24"/, `width="${size}"`).replace(/height="24"/, `height="${size}"`);
}

export const Icon: FC<{ svg: string; size?: number; class?: string }> = ({
  svg,
  size = 16,
  class: cls2,
}) => (
  <span
    class={`inline-flex items-center justify-center align-[-2px] leading-none text-current [&_svg]:block ${cls2 ?? ""}`}
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: sizedSvg(svg, size) }}
  />
);

export const CopyIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LCopy} size={size} />;
export const LinkIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LLink} size={size} />;
export const GlobeIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LGlobe} size={size} />;
export const FileIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LFile} size={size} />;
export const InboxIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LInbox} size={size} />;
export const CodeIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LCode} size={size} />;
export const PlusIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LPlus} size={size} />;
export const TrashIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LTrash} size={size} />;
export const RotateIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LRotate} size={size} />;
export const CheckIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LCheck} size={size} />;
export const SearchIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LSearch} size={size} />;
export const XIcon: FC<{ size?: number; class?: string }> = ({ size, class: cls2 }) => (
  <Icon svg={LX} size={size} class={cls2} />
);
export const MenuIcon: FC<{ size?: number; class?: string }> = ({ size, class: cls2 }) => (
  <Icon svg={LMenu} size={size} class={cls2} />
);
export const DashboardIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LLayoutDashboard} size={size} />
);
export const FileTextIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LFileText} size={size} />
);
export const DownloadIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LDownload} size={size} />
);
export const ImageIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LImage} size={size} />;
export const ImagesIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LImages} size={size} />;
export const MapPinIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LMapPin} size={size} />;
export const ChevronLeftIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LChevronLeft} size={size} />
);
export const ChevronRightIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LChevronRight} size={size} />
);
export const VoteIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LVote} size={size} />;
export const BarChartIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LBarChart} size={size} />
);
export const PencilIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LPencil} size={size} />;
export const EyeIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LEye} size={size} />;
export const EyeOffIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LEyeOff} size={size} />;
export const DatabaseIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LDatabase} size={size} />
);
export const LockIcon: FC<{ size?: number }> = ({ size }) => <Icon svg={LLock} size={size} />;
export const ArrowUpRightIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LArrowUpRight} size={size} />
);
export const TrendingUpIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LTrendingUp} size={size} />
);
export const TrendingDownIcon: FC<{ size?: number }> = ({ size }) => (
  <Icon svg={LTrendingDown} size={size} />
);

import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  StickyScrollTable,
  type StickyScrollTableColumn,
} from './StickyScrollTable';

interface DemoRow {
  id: string;
  target: string;
  codec: string;
  container: string;
  notes: string;
}

const demoColumns: readonly StickyScrollTableColumn<DemoRow>[] = [
  { key: 'target', header: 'Target', renderCell: (row) => row.target },
  {
    key: 'codec',
    header: 'Codec',
    renderCell: (row) => <code>{row.codec}</code>,
  },
  { key: 'container', header: 'Container', renderCell: (row) => row.container },
  { key: 'notes', header: 'Notes', renderCell: (row) => row.notes },
];

const demoRows: readonly DemoRow[] = [
  {
    id: 'row-1',
    target: 'Desktop Browser',
    codec: 'VP9',
    container: 'WebM',
    notes: 'Hardware or software WebCodecs path with alpha channel.',
  },
  {
    id: 'row-2',
    target: 'Universal Share',
    codec: 'H.264',
    container: 'MP4',
    notes: 'Widely supported opaque container across mobile and social.',
  },
];

const meta: Meta<typeof StickyScrollTable<DemoRow>> = {
  title: 'Components/StickyScrollTable',
  component: StickyScrollTable,
  parameters: {
    layout: 'padded',
  },
};

export default meta;
type Story = StoryObj<typeof StickyScrollTable<DemoRow>>;

export const Default: Story = {
  args: {
    columns: demoColumns,
    rows: demoRows,
    getRowKey: (row) => row.id,
    ariaLabel: 'Sample sticky scroll table',
    scrollLeftLabel: 'Scroll table left',
    scrollRightLabel: 'Scroll table right',
  },
};

import type { ResolutionPreset } from '../hooks/useRenderer';
import type { InputData } from '@shared/inputFormats';
import rocketSvg from '../assets/samples/rocket.svg?raw';
import spinnerSvg from '../assets/samples/spinner.svg?raw';
import gearSvg from '../assets/samples/gear.svg?raw';
import radarSvg from '../assets/samples/radar.svg?raw';
import orbitLottie from '../assets/samples/orbit.json?raw';

export interface SamplePreset {
  id: string;
  name: string;
  description: string;
  category: string;
  formatId: string;
  data: InputData;
  // Target capture settings
  duration: number;
  fps: number;
  format: string;
  isTransparent: boolean;
  preset?: ResolutionPreset;
  scale?: number;
}

export const SAMPLES: SamplePreset[] = [
  {
    id: 'rocket-launch',
    name: 'Rocket Launch',
    description:
      'Smooth floating rocket with pulsating flame and twinkling stars.',
    category: 'Illustration',
    duration: 10,
    fps: 30,
    format: 'mp4',
    isTransparent: false,
    preset: 'original',
    scale: 1,
    formatId: 'svg',
    data: rocketSvg,
  },
  {
    id: 'loading-spinner',
    name: 'Loading Spinner',
    description: 'Radial orbiting gradient dots with ambient center pulse.',
    category: 'UI Element',
    duration: 2,
    fps: 30,
    format: 'webm',
    isTransparent: true,
    preset: 'original',
    scale: 1,
    formatId: 'svg',
    data: spinnerSvg,
  },
  {
    id: 'mechanical-gear',
    name: 'Mechanical Gear',
    description:
      'Precision interlocking dual gears with smooth synchronized rotation.',
    category: 'Motion Graphics',
    duration: 6,
    fps: 30,
    format: 'gif',
    isTransparent: true,
    preset: 'original',
    scale: 1,
    formatId: 'svg',
    data: gearSvg,
  },
  {
    id: 'radar-scanner',
    name: 'Radar Scanner',
    description:
      'Native SVG SMIL animation with rotating beam, sonar waves, and pulsing targets.',
    category: 'SMIL Animation',
    duration: 4,
    fps: 30,
    format: 'mp4',
    isTransparent: false,
    preset: 'original',
    scale: 1,
    formatId: 'svg',
    data: radarSvg,
  },
  {
    id: 'orbit-rings',
    name: 'Orbit Rings',
    description:
      'Self-contained Lottie vector animation with synchronized orbiting rings and pulsing core.',
    category: 'Lottie JSON',
    duration: 3,
    fps: 30,
    format: 'gif',
    isTransparent: true,
    preset: 'original',
    scale: 1,
    formatId: 'lottie-json',
    data: orbitLottie,
  },
];

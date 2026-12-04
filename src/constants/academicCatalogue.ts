export {
  ACADEMIC_COLLEGES,
  findProgrammePlacement,
  getDepartmentsForCollege,
  getProgrammesForDepartment,
  type AcademicCollege,
  type AcademicDepartment,
  type AcademicProgramme,
  type CatalogueProgrammeMetadata,
  type ProgrammePlacementLookup,
} from '../../shared/academicCatalogue';

export interface ProgrammeTrack {
  id: string;
  title: string;
  summary: string;
  focusAreas: string[];
}

export const PROGRAMME_TRACKS: ProgrammeTrack[] = [
  {
    id: 'frontend_engineering',
    title: 'Frontend Engineering',
    summary:
      'Semantic HTML, modern CSS layout systems, TypeScript, and component-driven React interfaces.',
    focusAreas: ['HTML5 & Accessibility', 'Responsive CSS & Grid', 'TypeScript & React'],
  },
  {
    id: 'backend_apis',
    title: 'Backend & Data Engineering',
    summary:
      'Data modelling, user authentication, and real-time web application workflows.',
    focusAreas: ['Data Modelling', 'Access Control', 'Real-Time Sync'],
  },
  {
    id: 'fullstack_web',
    title: 'Full-Stack Web Development',
    summary:
      'End-to-end web engineering connecting responsive interfaces with reliable cloud storage.',
    focusAreas: ['React + TypeScript', 'Cloud Storage & Sync', 'Live Deployment'],
  },
  {
    id: 'ui_responsive_systems',
    title: 'UI Engineering & Design Systems',
    summary:
      'Mobile-first design, reusable component libraries, and accessible interfaces.',
    focusAreas: ['Mobile-First Layout', 'Design Tokens', 'Component Systems'],
  },
];

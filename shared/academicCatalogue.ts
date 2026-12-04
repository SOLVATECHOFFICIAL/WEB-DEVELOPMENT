export interface CatalogueProgrammeMetadata {
  placementUncertain?: boolean;
  legacyCollegeId?: 'COSSCED' | 'COMSED' | 'COSPED' | 'COVED' | 'COLCAED';
  legacyCollegeCode?: string;
  placementNote?: string;
}

export interface AcademicProgramme {
  id: string;
  name: string;
  qualificationType: string;
  metadata?: CatalogueProgrammeMetadata;
}

export interface AcademicDepartment {
  id: string;
  name: string;
  programmes: AcademicProgramme[];
}

export interface AcademicCollege {
  id: string;
  code: 'COSSCED' | 'COMSED' | 'COSPED' | 'COVED' | 'COLCAED';
  name: string;
  departments: AcademicDepartment[];
}

export interface ProgrammePlacementLookup {
  college: AcademicCollege;
  department: AcademicDepartment;
  programme: AcademicProgramme;
}

export const ACADEMIC_COLLEGES: AcademicCollege[] = [
  {
    id: 'cossced',
    code: 'COSSCED',
    name: 'College of Social Sciences Education (COSSCED)',
    departments: [
      {
        id: 'cossced_economics',
        name: 'Department of Economics Education',
        programmes: [
          {
            id: 'cossced_bsc_economics',
            name: 'B.Sc. Economics',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'cossced_bsc_ed_economics',
            name: 'B.Sc. Ed. Economics',
            qualificationType: 'B.Sc. Ed.',
          },
        ],
      },
      {
        id: 'cossced_geography',
        name: 'Department of Geographical and Environmental Education',
        programmes: [
          {
            id: 'cossced_bsc_geography',
            name: 'B.Sc. Geography',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'cossced_bsc_ed_geography',
            name: 'B.Sc. Ed. Geography',
            qualificationType: 'B.Sc. Ed.',
          },
          {
            id: 'cossced_bsc_environmental_studies',
            name: 'B.Sc. Environmental Studies',
            qualificationType: 'B.Sc.',
            metadata: {
              placementUncertain: true,
              placementNote: 'Housed under Geographical and Environmental Education catalogue scope.',
            },
          },
          {
            id: 'cossced_bsc_urban_regional_planning',
            name: 'B.Sc. Urban and Regional Planning',
            qualificationType: 'B.Sc.',
            metadata: {
              placementUncertain: true,
              placementNote: 'Housed under Geographical and Environmental Education catalogue scope.',
            },
          },
          {
            id: 'cossced_bsc_transport_management',
            name: 'B.Sc. Transport Management',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'cossced_bsc_ed_transport_management',
            name: 'B.Sc. Ed. Transport Management',
            qualificationType: 'B.Sc. Ed.',
          },
        ],
      },
      {
        id: 'cossced_political_science',
        name: 'Department of Political Science Education',
        programmes: [
          {
            id: 'cossced_bsc_political_science',
            name: 'B.Sc. Political Science',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'cossced_bsc_ed_political_science',
            name: 'B.Sc. Ed. Political Science',
            qualificationType: 'B.Sc. Ed.',
          },
          {
            id: 'cossced_bed_civic_citizenship',
            name: 'B.Ed. Civic and Citizenship Education',
            qualificationType: 'B.Ed.',
            metadata: {
              placementUncertain: true,
              placementNote: 'Retained alongside B.Sc. Ed. Civics and Citizenship variant.',
            },
          },
          {
            id: 'cossced_bsc_ed_civics_citizenship',
            name: 'B.Sc. Ed. Civics and Citizenship',
            qualificationType: 'B.Sc. Ed.',
            metadata: {
              placementUncertain: true,
              placementNote: 'Retained alongside B.Ed. Civic and Citizenship Education variant.',
            },
          },
        ],
      },
      {
        id: 'cossced_sociological_studies',
        name: 'Department of Sociological Studies Education',
        programmes: [
          {
            id: 'cossced_bsc_ed_social_studies',
            name: 'B.Sc. Ed. Social Studies',
            qualificationType: 'B.Sc. Ed.',
          },
          {
            id: 'cossced_bed_social_studies_civic',
            name: 'B.Ed. Social Studies and Civic Education',
            qualificationType: 'B.Ed.',
            metadata: {
              placementUncertain: true,
              placementNote: 'Retained separate from B.Sc. Ed. Social Studies.',
            },
          },
          {
            id: 'cossced_bsc_social_work',
            name: 'B.Sc. Social Work',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'cossced_bsc_personnel_management',
            name: 'B.Sc. Personnel Management',
            qualificationType: 'B.Sc.',
            metadata: {
              placementUncertain: true,
              legacyCollegeId: 'COMSED',
              legacyCollegeCode: 'COMSSED',
              placementNote: 'Cross-referenced between COSSCED and COMSED administrative listings.',
            },
          },
          {
            id: 'cossced_bsc_ed_personnel_management',
            name: 'B.Sc. Ed. Personnel Management',
            qualificationType: 'B.Sc. Ed.',
            metadata: {
              placementUncertain: true,
              legacyCollegeId: 'COMSED',
              legacyCollegeCode: 'COMSSED',
              placementNote: 'Cross-referenced between COSSCED and COMSED administrative listings.',
            },
          },
        ],
      },
    ],
  },
  {
    id: 'comsed',
    code: 'COMSED',
    name: 'College of Management Science Education (COMSED)',
    departments: [
      {
        id: 'comsed_accounting',
        name: 'Department of Accounting',
        programmes: [
          {
            id: 'comsed_bsc_accounting',
            name: 'B.Sc. Accounting',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'comsed_bsc_ed_accounting',
            name: 'B.Sc. Ed. Accounting',
            qualificationType: 'B.Sc. Ed.',
          },
        ],
      },
      {
        id: 'comsed_marketing_oim',
        name: 'Department of Marketing & Office and Information Management',
        programmes: [
          {
            id: 'comsed_bsc_oim',
            name: 'B.Sc. Office and Information Management',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'comsed_bsc_marketing',
            name: 'B.Sc. Marketing',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'comsed_bsc_ed_marketing',
            name: 'B.Sc. Ed. Marketing',
            qualificationType: 'B.Sc. Ed.',
          },
        ],
      },
      {
        id: 'comsed_hospitality_tourism',
        name: 'Department of Hospitality and Tourism Management',
        programmes: [
          {
            id: 'comsed_bsc_hospitality_tourism',
            name: 'B.Sc. Hospitality and Tourism Management',
            qualificationType: 'B.Sc.',
            metadata: {
              legacyCollegeId: 'COVED',
              legacyCollegeCode: 'COVED',
              placementNote:
                'Current placement under COMSED; legacy COVED placement preserved in catalogue metadata.',
            },
          },
        ],
      },
    ],
  },
  {
    id: 'cosped',
    code: 'COSPED',
    name: 'College of Specialised and Professional Education (COSPED)',
    departments: [
      {
        id: 'cosped_early_primary',
        name: 'Department of Early Childhood Education & Primary Education Studies',
        programmes: [
          {
            id: 'cosped_bed_ecce',
            name: 'B.Ed. Early Childhood Care Education',
            qualificationType: 'B.Ed.',
          },
          {
            id: 'cosped_bed_pes',
            name: 'B.Ed. Primary Education Studies',
            qualificationType: 'B.Ed.',
          },
        ],
      },
      {
        id: 'cosped_educational_management',
        name: 'Department of Educational Management',
        programmes: [
          {
            id: 'cosped_bed_ed_management',
            name: 'B.Ed. Educational Management',
            qualificationType: 'B.Ed.',
          },
        ],
      },
      {
        id: 'cosped_guidance_counselling',
        name: 'Department of Guidance and Counselling',
        programmes: [
          {
            id: 'cosped_bed_guidance_counselling',
            name: 'B.Ed. Guidance and Counselling',
            qualificationType: 'B.Ed.',
          },
        ],
      },
      {
        id: 'cosped_adult_special',
        name: 'Department of Adult Education & Special Education',
        programmes: [
          {
            id: 'cosped_bed_special_needs',
            name: 'B.Ed. Special Needs Education',
            qualificationType: 'B.Ed.',
          },
          {
            id: 'cosped_bed_adult_continuous',
            name: 'B.Ed. Adult and Continuous Education',
            qualificationType: 'B.Ed.',
          },
        ],
      },
    ],
  },
  {
    id: 'coved',
    code: 'COVED',
    name: 'College of Vocational and Entrepreneurship Education (COVED)',
    departments: [
      {
        id: 'coved_agricultural_science',
        name: 'Department of Agricultural Science Education',
        programmes: [
          {
            id: 'coved_bsc_ed_agric',
            name: 'B.Sc. Ed. Agricultural Science',
            qualificationType: 'B.Sc. Ed.',
          },
          {
            id: 'coved_bsc_agric',
            name: 'B.Sc. Agricultural Science',
            qualificationType: 'B.Sc.',
          },
        ],
      },
      {
        id: 'coved_home_economics_hospitality',
        name: 'Department of Home Economics & Hotel Management',
        programmes: [
          {
            id: 'coved_bed_home_economics',
            name: 'B.Ed. Home Economics',
            qualificationType: 'B.Ed.',
          },
          {
            id: 'coved_bsc_ed_home_economics',
            name: 'B.Sc. Ed. Home Economics',
            qualificationType: 'B.Sc. Ed.',
          },
          {
            id: 'coved_bsc_home_economics',
            name: 'B.Sc. Home Economics',
            qualificationType: 'B.Sc.',
          },
          {
            id: 'coved_bsc_hotel_management',
            name: 'B.Sc. Hotel Management',
            qualificationType: 'B.Sc.',
            metadata: {
              placementUncertain: true,
              legacyCollegeId: 'COMSED',
              placementNote:
                'Retained under COVED; related Hospitality and Tourism Management sits under COMSED.',
            },
          },
        ],
      },
      {
        id: 'coved_business_secretarial',
        name: 'Department of Business & Secretarial Education',
        programmes: [
          {
            id: 'coved_bsc_ed_business_education',
            name: 'B.Sc. Ed. Business Education',
            qualificationType: 'B.Sc. Ed.',
          },
          {
            id: 'coved_bsc_ed_secretarial_studies',
            name: 'B.Sc. Ed. Secretarial Studies',
            qualificationType: 'B.Sc. Ed.',
            metadata: {
              placementUncertain: true,
              legacyCollegeId: 'COMSED',
              placementNote: 'Retained under COVED with legacy COMSED Office Management alignment noted.',
            },
          },
        ],
      },
      {
        id: 'coved_entrepreneurship',
        name: 'Department of Entrepreneurship Education',
        programmes: [
          {
            id: 'coved_bed_entrepreneurship',
            name: 'B.Ed. Entrepreneurship',
            qualificationType: 'B.Ed.',
          },
          {
            id: 'coved_bsc_entrepreneurship',
            name: 'B.Sc. Entrepreneurship',
            qualificationType: 'B.Sc.',
          },
        ],
      },
    ],
  },
  {
    id: 'colcaed',
    code: 'COLCAED',
    name: 'College of Languages and Communication Arts Education (COLCAED)',
    departments: [
      {
        id: 'colcaed_english',
        name: 'Department of English & Literary Studies',
        programmes: [
          {
            id: 'colcaed_ba_ed_english_lit',
            name: 'B.A. Ed. English and Literature in English',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_ed_english',
            name: 'B.A. Ed. English',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_english_lang_lit',
            name: 'B.A. English Language and Literature in English',
            qualificationType: 'B.A.',
          },
          {
            id: 'colcaed_ba_english',
            name: 'B.A. English',
            qualificationType: 'B.A.',
          },
        ],
      },
      {
        id: 'colcaed_foreign_languages',
        name: 'Department of Foreign Languages (French & Arabic)',
        programmes: [
          {
            id: 'colcaed_ba_ed_french',
            name: 'B.A. Ed. French',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_french',
            name: 'B.A. French',
            qualificationType: 'B.A.',
          },
          {
            id: 'colcaed_ba_ed_arabic',
            name: 'B.A. Ed. Arabic',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_arabic',
            name: 'B.A. Arabic',
            qualificationType: 'B.A.',
          },
        ],
      },
      {
        id: 'colcaed_nigerian_languages',
        name: 'Department of Nigerian Languages',
        programmes: [
          {
            id: 'colcaed_ba_ed_yoruba',
            name: 'B.A. Ed. Yoruba',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_yoruba',
            name: 'B.A. Yoruba',
            qualificationType: 'B.A.',
          },
          {
            id: 'colcaed_ba_ed_hausa',
            name: 'B.A. Ed. Hausa',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_hausa',
            name: 'B.A. Hausa',
            qualificationType: 'B.A.',
          },
          {
            id: 'colcaed_ba_ed_igbo',
            name: 'B.A. Ed. Igbo',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_igbo',
            name: 'B.A. Igbo',
            qualificationType: 'B.A.',
          },
        ],
      },
      {
        id: 'colcaed_language_communication',
        name: 'Department of Language Arts & Communication',
        programmes: [
          {
            id: 'colcaed_ba_ed_language_arts_comm',
            name: 'B.A. Ed. Language Arts and Communication',
            qualificationType: 'B.A. Ed.',
          },
          {
            id: 'colcaed_ba_comm_language_arts',
            name: 'B.A. Communication and Language Arts',
            qualificationType: 'B.A.',
          },
        ],
      },
    ],
  },
];

export function getDepartmentsForCollege(collegeId: string): AcademicDepartment[] {
  const college = ACADEMIC_COLLEGES.find((item) => item.id === collegeId);
  return college ? college.departments : [];
}

export function getProgrammesForDepartment(
  collegeId: string,
  departmentId: string
): AcademicProgramme[] {
  const departments = getDepartmentsForCollege(collegeId);
  const department = departments.find((item) => item.id === departmentId);
  return department ? department.programmes : [];
}

export function findProgrammePlacement(
  collegeId: string,
  departmentId: string,
  programmeId: string
): ProgrammePlacementLookup | null {
  const college = ACADEMIC_COLLEGES.find((item) => item.id === collegeId);
  if (!college) return null;

  const department = college.departments.find((item) => item.id === departmentId);
  if (!department) return null;

  const programme = department.programmes.find((item) => item.id === programmeId);
  if (!programme) return null;

  return { college, department, programme };
}

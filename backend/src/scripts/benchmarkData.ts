export interface BenchmarkProduct {
  part_number: string;
  product_name: string;
  manufacturer: string;
  size: string;
}

/**
 * 25 representative industrial product records modeled after standard OEM catalog formats
 * (SKF, Siemens, Festo, Schneider Electric, Omron, SMC, ABB, Phoenix Contact, Bosch Rexroth).
 * Note: Compiled as a synthetic benchmark dataset for parser accuracy evaluation.
 */
export const BENCHMARK_PRODUCTS: BenchmarkProduct[] = [
  {
    part_number: '6205-2RS1',
    product_name: 'Deep Groove Ball Bearing Sealed',
    manufacturer: 'SKF',
    size: '25x52x15 mm',
  },
  {
    part_number: '6308-2Z',
    product_name: 'Single Row Ball Bearing Shielded',
    manufacturer: 'SKF',
    size: '40x90x23 mm',
  },
  {
    part_number: '22210-E',
    product_name: 'Spherical Roller Bearing Cylindrical Bore',
    manufacturer: 'SKF',
    size: '50x90x23 mm',
  },
  {
    part_number: '6ES7214-1AG40-0XB0',
    product_name: 'SIMATIC S7-1200 CPU 1214C DC/DC/DC',
    manufacturer: 'Siemens',
    size: '110x100x75 mm, 24V DC',
  },
  {
    part_number: '6EP1334-2BA20',
    product_name: 'SITOP PSU100S Stabilized Power Supply',
    manufacturer: 'Siemens',
    size: '24V DC / 10A, 70x125x120 mm',
  },
  {
    part_number: '3RT2026-1BB40',
    product_name: 'SIRIUS Power Contactor 3-Pole AC-3',
    manufacturer: 'Siemens',
    size: '25A / 11 kW, 24V DC Coil',
  },
  {
    part_number: '3RV2011-1JA10',
    product_name: 'SIRIUS Motor Starter Protector Class 10',
    manufacturer: 'Siemens',
    size: '7-10A, Size S00',
  },
  {
    part_number: 'DSBC-50-100-PPVA-N3',
    product_name: 'ISO 15552 Double-Acting Pneumatic Cylinder',
    manufacturer: 'Festo',
    size: '50 mm Bore x 100 mm Stroke',
  },
  {
    part_number: 'VUVG-L14-M52-MT-G18-1P3',
    product_name: 'Compact 5/2-Way Solenoid Valve',
    manufacturer: 'Festo',
    size: 'G1/8 Port, 24V DC',
  },
  {
    part_number: 'MS4-LFR-1/4-D7-CRM-AS',
    product_name: 'Filter Regulator with Pressure Gauge',
    manufacturer: 'Festo',
    size: 'G1/4 Port, 40 um, 0.5-12 bar',
  },
  {
    part_number: 'QS-8-6',
    product_name: 'Push-In Straight Reducer Fitting',
    manufacturer: 'Festo',
    size: '8 mm to 6 mm OD',
  },
  {
    part_number: 'LC1D25M7',
    product_name: 'TeSys D 3-Pole Contactor',
    manufacturer: 'Schneider Electric',
    size: '25A, 220V AC Coil',
  },
  {
    part_number: 'A9F74216',
    product_name: 'Acti9 iC60N Miniature Circuit Breaker 2P',
    manufacturer: 'Schneider Electric',
    size: '16A Curve C, 6 kA',
  },
  {
    part_number: 'XB4BA31',
    product_name: 'Harmony Flush Green Pushbutton Switch',
    manufacturer: 'Schneider Electric',
    size: '22 mm Cutout, 1 NO',
  },
  {
    part_number: 'E2E-X5ME1',
    product_name: 'Inductive Proximity Sensor Shielded NPN',
    manufacturer: 'Omron',
    size: 'M12 x 43 mm, 5 mm Sensing',
  },
  {
    part_number: 'MY4N-GS-24VDC',
    product_name: 'General Purpose 4PDT Plug-In Relay',
    manufacturer: 'Omron',
    size: '24V DC Coil, 5A Contacts',
  },
  {
    part_number: 'CP1E-N30DR-A',
    product_name: 'Compact Programmable Logic Controller',
    manufacturer: 'Omron',
    size: '18 In / 12 Relay Out, 100-240V AC',
  },
  {
    part_number: 'CDQ2B32-50DZ',
    product_name: 'Compact Pneumatic Cylinder Double Acting',
    manufacturer: 'SMC',
    size: '32 mm Bore x 50 mm Stroke',
  },
  {
    part_number: 'SY5120-5LZD-01',
    product_name: '5-Port Pilot Operated Solenoid Valve',
    manufacturer: 'SMC',
    size: '1/8 PT Port, 24V DC',
  },
  {
    part_number: 'KQ2H08-02AS',
    product_name: 'One-Touch Male Connector Fitting',
    manufacturer: 'SMC',
    size: '8 mm Tube x R1/4 Thread',
  },
  {
    part_number: '2904600',
    product_name: 'QUINT4-PS/1AC/24DC/5 DIN Rail Power Supply',
    manufacturer: 'Phoenix Contact',
    size: '24V DC / 5A, 36x130x125 mm',
  },
  {
    part_number: '3044102',
    product_name: 'UT 4 Feed-Through Screw Terminal Block',
    manufacturer: 'Phoenix Contact',
    size: '4 mm2, 800V / 32A, Gray',
  },
  {
    part_number: '1SVR730885R3300',
    product_name: 'CM-MPS.41S Three-Phase Monitoring Relay',
    manufacturer: 'ABB',
    size: '3x300-500V AC, 22.5 mm Width',
  },
  {
    part_number: 'ACS355-03E-08A8-4',
    product_name: 'Machinery Variable Frequency Drive 3-Phase',
    manufacturer: 'ABB',
    size: '4 kW / 8.8A, 380-480V AC',
  },
  {
    part_number: 'R900561278',
    product_name: '4WE 6 D6X/EG24N9K4 Directional Spool Valve',
    manufacturer: 'Bosch Rexroth',
    size: 'NG6 CETOP 3, 24V DC, 350 bar',
  },
];

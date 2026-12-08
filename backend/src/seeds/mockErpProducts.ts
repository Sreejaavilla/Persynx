import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { normalizePartNumber } from '../services/partNumberNormalization.js';

interface MockErpProductDefinition {
  seedKey: string;
  partNumber: string;
  productName: string;
  manufacturer: string | null;
  size: string | null;
  specs: Prisma.InputJsonValue;
}

const UUID_NAMESPACE = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex');

const productDefinitions: readonly MockErpProductDefinition[] = [
  {
    seedKey: 'northstar-motor-075-460',
    partNumber: 'NS-MTR-075-460',
    productName: 'Three-phase AC induction motor 0.75 kW',
    manufacturer: 'Northstar Motion',
    size: 'IEC 80 frame',
    specs: { category: 'motor', ratedPowerKw: 0.75, voltageV: 460, phases: 3 },
  },
  {
    seedKey: 'northstar-motor-075-461',
    partNumber: 'NS-MTR-075-461',
    productName: 'Three-phase AC induction motor 0.75 kW',
    manufacturer: 'Northstar Motion',
    size: 'IEC 80 frame',
    specs: { category: 'motor', ratedPowerKw: 0.75, voltageV: 460, phases: 3 },
  },
  {
    seedKey: 'meridian-motor-075-460',
    partNumber: 'MD-MTR-075-460',
    productName: 'Three-phase AC induction motor 0.75 kW',
    manufacturer: 'Meridian Motion',
    size: 'IEC 80 frame',
    specs: { category: 'motor', ratedPowerKw: 0.75, voltageV: 460, phases: 3 },
  },
  {
    seedKey: 'northstar-vfd-22k-400',
    partNumber: 'VFD-2K2-400',
    productName: 'Variable-frequency drive 2.2 kW 400 V',
    manufacturer: 'Northstar Drives',
    size: '200 x 150 x 180 mm',
    specs: { category: 'drive', ratedPowerKw: 2.2, inputVoltageV: 400, phases: 3 },
  },
  {
    seedKey: 'meridian-vfd-22k-400',
    partNumber: 'VFD-2K2-400',
    productName: 'Variable-frequency drive 2.2 kW 400 V',
    manufacturer: 'Meridian Controls',
    size: '205 x 155 x 182 mm',
    specs: { category: 'drive', ratedPowerKw: 2.2, inputVoltageV: 400, phases: 3 },
  },
  {
    seedKey: 'northstar-vfd-22k-401',
    partNumber: 'VFD-2K2-401',
    productName: 'Variable-frequency drive 2.2 kW 400 V',
    manufacturer: 'Northstar Drives',
    size: '200 x 150 x 180 mm',
    specs: { category: 'drive', ratedPowerKw: 2.2, inputVoltageV: 400, phases: 3 },
  },
  {
    seedKey: 'proximity-sensor-pnp',
    partNumber: 'SNS-PRX-M18-PNP',
    productName: 'Inductive proximity sensor M18 PNP',
    manufacturer: 'Apex Sensing',
    size: 'M18 x 60 mm',
    specs: { category: 'sensor', sensingDistanceMm: 8, output: 'PNP NO', voltageV: 24 },
  },
  {
    seedKey: 'proximity-sensor-npn',
    partNumber: 'SNS-PRX-M18-NPN',
    productName: 'Inductive proximity sensor M18 NPN',
    manufacturer: 'Apex Sensing',
    size: 'M18 x 60 mm',
    specs: { category: 'sensor', sensingDistanceMm: 8, output: 'NPN NO', voltageV: 24 },
  },
  {
    seedKey: 'power-supply-24v-10a',
    partNumber: 'PWR-24V-10A',
    productName: 'DIN-rail switching power supply 24 V 10 A',
    manufacturer: 'Vector Power',
    size: '125 x 125 x 110 mm',
    specs: { category: 'power supply', outputVoltageV: 24, outputCurrentA: 10 },
  },
  {
    seedKey: 'power-supply-24v-10b',
    partNumber: 'PWR-24V-10B',
    productName: 'DIN rail switching power supply 24 V 10 A',
    manufacturer: 'Vector Power',
    size: '125 x 125 x 110 mm',
    specs: { category: 'power supply', outputVoltageV: 24, outputCurrentA: 10 },
  },
  {
    seedKey: 'servo-motor-400w',
    partNumber: 'SRV-MTR-400W-230',
    productName: 'AC servo motor 400 W with incremental encoder',
    manufacturer: 'Meridian Motion',
    size: '60 mm flange',
    specs: { category: 'servo motor', ratedPowerW: 400, voltageV: 230, encoderPpr: 2500 },
  },
  {
    seedKey: 'servo-motor-750w',
    partNumber: 'SRV-MTR-750W-230',
    productName: 'AC servo motor 750 W with incremental encoder',
    manufacturer: 'Apex Motion',
    size: '80 mm flange',
    specs: { category: 'servo motor', ratedPowerW: 750, voltageV: 230, encoderPpr: 2500 },
  },
  {
    seedKey: 'plc-cpu-16di',
    partNumber: 'PLC-CPU-16DI-24',
    productName: 'Compact PLC CPU with 16 digital inputs',
    manufacturer: 'Northstar Controls',
    size: '90 x 100 x 75 mm',
    specs: { category: 'PLC', digitalInputs: 16, supplyVoltageV: 24, ethernet: true },
  },
  {
    seedKey: 'plc-cpu-32di',
    partNumber: 'PLC-CPU-32DI-24',
    productName: 'Compact PLC CPU with 32 digital inputs',
    manufacturer: 'Northstar Controls',
    size: '110 x 100 x 75 mm',
    specs: { category: 'PLC', digitalInputs: 32, supplyVoltageV: 24, ethernet: true },
  },
  {
    seedKey: 'plc-digital-input-16',
    partNumber: 'PLC-DI-16-24',
    productName: 'PLC digital input module 16 channel 24 V DC',
    manufacturer: 'Northstar Controls',
    size: '35 mm DIN rail',
    specs: { category: 'PLC I/O', inputs: 16, inputVoltageV: 24 },
  },
  {
    seedKey: 'plc-digital-output-16',
    partNumber: 'PLC-DO-16-24',
    productName: 'PLC digital output module 16 channel 24 V DC',
    manufacturer: 'Northstar Controls',
    size: '35 mm DIN rail',
    specs: { category: 'PLC I/O', outputs: 16, outputVoltageV: 24 },
  },
  {
    seedKey: 'relay-24v-2co',
    partNumber: 'RLY-24V-2CO',
    productName: 'Plug-in control relay 24 V DC two changeover contacts',
    manufacturer: 'Apex Electrics',
    size: '14 mm socket',
    specs: { category: 'relay', coilVoltageV: 24, contactSets: 2 },
  },
  {
    seedKey: 'relay-24v-4co',
    partNumber: 'RLY-24V-4CO',
    productName: 'Plug-in control relay 24 V DC four changeover contacts',
    manufacturer: null,
    size: '27 mm socket',
    specs: { category: 'relay', coilVoltageV: 24, contactSets: 4 },
  },
  {
    seedKey: 'contactor-9a-24dc',
    partNumber: 'CNT-9A-24DC',
    productName: 'Three-pole contactor 9 A with 24 V DC coil',
    manufacturer: 'Apex Electrics',
    size: '45 x 80 x 85 mm',
    specs: { category: 'contactor', poles: 3, ratedCurrentA: 9, coilVoltageV: 24 },
  },
  {
    seedKey: 'contactor-9a-120ac',
    partNumber: 'CNT-9A-120AC',
    productName: 'Three-pole contactor 9 A with 120 V AC coil',
    manufacturer: 'Meridian Controls',
    size: '45 x 80 x 85 mm',
    specs: { category: 'contactor', poles: 3, ratedCurrentA: 9, coilVoltageV: 120 },
  },
  {
    seedKey: 'breaker-3p-16a',
    partNumber: 'CB-3P-16A-C',
    productName: 'Miniature circuit breaker three-pole 16 A curve C',
    manufacturer: 'Vector Power',
    size: '54 mm wide',
    specs: { category: 'circuit breaker', poles: 3, ratedCurrentA: 16, tripCurve: 'C' },
  },
  {
    seedKey: 'breaker-3p-20a',
    partNumber: 'CB-3P-20A-C',
    productName: 'Miniature circuit breaker three-pole 20 A curve C',
    manufacturer: 'Vector Power',
    size: '54 mm wide',
    specs: { category: 'circuit breaker', poles: 3, ratedCurrentA: 20, tripCurve: 'C' },
  },
  {
    seedKey: 'centrifugal-pump-25-10',
    partNumber: 'PMP-CF-25-10',
    productName: 'Centrifugal water pump 25 mm inlet 1.0 kW',
    manufacturer: 'Meridian Fluid Systems',
    size: '25 mm inlet and outlet',
    specs: { category: 'pump', inletMm: 25, outletMm: 25, ratedPowerKw: 1.0 },
  },
  {
    seedKey: 'centrifugal-pump-25-12',
    partNumber: 'PMP-CF-25-12',
    productName: 'Centrifugal water pump 25 mm inlet 1.2 kW',
    manufacturer: 'Meridian Fluid Systems',
    size: '25 mm inlet and outlet',
    specs: { category: 'pump', inletMm: 25, outletMm: 25, ratedPowerKw: 1.2 },
  },
  {
    seedKey: 'solenoid-valve-24dc',
    partNumber: 'VLV-SOL-14-24DC',
    productName: 'Solenoid valve 1/4 inch normally closed 24 V DC',
    manufacturer: 'Meridian Fluid Systems',
    size: '1/4 inch port',
    specs: { category: 'valve', portInches: 0.25, coilVoltageV: 24, state: 'normally closed' },
  },
  {
    seedKey: 'solenoid-valve-120ac',
    partNumber: 'VLV-SOL-14-120AC',
    productName: 'Solenoid valve 1/4 inch normally closed 120 V AC',
    manufacturer: 'Apex Fluid Controls',
    size: '1/4 inch port',
    specs: { category: 'valve', portInches: 0.25, coilVoltageV: 120, state: 'normally closed' },
  },
  {
    seedKey: 'bearing-6205-2rs',
    partNumber: 'BRG-6205-2RS',
    productName: 'Deep-groove ball bearing 6205 double rubber seal',
    manufacturer: 'Northstar Bearings',
    size: '25 x 52 x 15 mm',
    specs: { category: 'bearing', boreMm: 25, outerDiameterMm: 52, widthMm: 15, seal: '2RS' },
  },
  {
    seedKey: 'bearing-6205-2z',
    partNumber: 'BRG-6205-2Z',
    productName: 'Deep-groove ball bearing 6205 double metal shield',
    manufacturer: 'Northstar Bearings',
    size: '25 x 52 x 15 mm',
    specs: { category: 'bearing', boreMm: 25, outerDiameterMm: 52, widthMm: 15, seal: '2Z' },
  },
  {
    seedKey: 'encoder-1024-htl',
    partNumber: 'ENC-1024-HTL-5V',
    productName: 'Incremental rotary encoder 1024 PPR HTL',
    manufacturer: 'Apex Sensing',
    size: '58 mm housing',
    specs: { category: 'encoder', resolutionPpr: 1024, output: 'HTL', supplyVoltageV: 5 },
  },
  {
    seedKey: 'encoder-1024-htl-stainless',
    partNumber: 'ENC-1024-HTL-SS',
    productName: 'Incremental rotary encoder 1024 PPR HTL stainless housing',
    manufacturer: 'Apex Sensing',
    size: '58 mm stainless housing',
    specs: { category: 'encoder', resolutionPpr: 1024, output: 'HTL', housing: 'stainless steel' },
  },
  {
    seedKey: 'cable-4c-18awg',
    partNumber: 'CBL-4C-18AWG-100M',
    productName: 'Industrial control cable four conductor 18 AWG',
    manufacturer: 'Vector Cable Works',
    size: '100 m reel',
    specs: { category: 'cable', conductors: 4, awg: 18, lengthM: 100 },
  },
  {
    seedKey: 'cable-4c-16awg',
    partNumber: 'CBL-4C-16AWG-100M',
    productName: 'Industrial control cable four conductor 16 AWG',
    manufacturer: 'Vector Cable Works',
    size: '100 m reel',
    specs: { category: 'cable', conductors: 4, awg: 16, lengthM: 100 },
  },
  {
    seedKey: 'hmi-7-ethernet',
    partNumber: 'HMI-7-ETH-24',
    productName: 'Operator interface panel 7 inch touchscreen Ethernet',
    manufacturer: 'Northstar Controls',
    size: '210 x 150 x 45 mm',
    specs: { category: 'HMI', displayInches: 7, touchscreen: true, ethernet: true },
  },
  {
    seedKey: 'hmi-7-ethernet-r',
    partNumber: 'HMI-7-ETH-R',
    productName: 'Operator interface panel 7 inch touchscreen Ethernet',
    manufacturer: 'Meridian Controls',
    size: '215 x 155 x 46 mm',
    specs: { category: 'HMI', displayInches: 7, touchscreen: true, ethernet: true },
  },
  {
    seedKey: 'air-filter-5um',
    partNumber: 'FLT-AIR-5UM-14',
    productName: 'Pneumatic air filter 5 micron 1/4 inch port',
    manufacturer: 'Apex Fluid Controls',
    size: '1/4 inch port',
    specs: { category: 'pneumatic filter', filtrationMicrons: 5, portInches: 0.25 },
  },
  {
    seedKey: 'temperature-probe-pt100',
    partNumber: 'TMP-PT100-150',
    productName: 'Industrial RTD temperature probe PT100',
    manufacturer: null,
    size: null,
    specs: { category: 'temperature sensor', sensorType: 'PT100', probeLengthMm: 150 },
  },
  {
    seedKey: 'flow-meter-1in',
    partNumber: 'FLW-MTR-1IN-10',
    productName: 'Inline electromagnetic flow meter 1 inch',
    manufacturer: 'Meridian Fluid Systems',
    size: '1 inch port',
    specs: { category: 'flow meter', portInches: 1, accuracyPercent: 0.5 },
  },
  {
    seedKey: 'fuse-10a-250v',
    partNumber: 'FUSE-10A-250V-5X20',
    productName: 'Glass cartridge fuse 10 A 250 V',
    manufacturer: 'Vector Power',
    size: '5 x 20 mm',
    specs: { category: 'fuse', ratedCurrentA: 10, ratedVoltageV: 250, dimensionsMm: '5x20' },
  },
  {
    seedKey: 'm12-5pin-female',
    partNumber: 'CON-M12-5P-F-STRAIGHT',
    productName: 'M12 circular connector five-pin female straight',
    manufacturer: null,
    size: 'M12',
    specs: { category: 'connector', pins: 5, gender: 'female', orientation: 'straight' },
  },
  {
    seedKey: 'label-printer-4in',
    partNumber: 'OFF-LBL-PRN-4IN-USB',
    productName: 'Desktop thermal label printer 4 inch USB',
    manufacturer: 'Cedar Office Systems',
    size: '220 x 180 x 150 mm',
    specs: { category: 'office equipment', printWidthInches: 4, interface: 'USB' },
  },
];

function deterministicUuid(seedKey: string): string {
  const digest = createHash('sha1')
    .update(UUID_NAMESPACE)
    .update(`persynx-mock-erp-v1:${seedKey}`)
    .digest();

  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;

  const hex = digest.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createMockErpProducts(): Prisma.ErpProductCreateManyInput[] {
  return productDefinitions.map(({ seedKey, ...product }) => {
    const normalizedPartNumber = normalizePartNumber(product.partNumber);
    if (!normalizedPartNumber) {
      throw new Error(`Mock ERP product "${seedKey}" has an invalid part number.`);
    }

    return {
      id: deterministicUuid(seedKey),
      ...product,
      normalizedPartNumber,
    };
  });
}

export const mockErpProducts = createMockErpProducts();

import { XRDevice, metaQuest3 } from 'iwer';

export function installMock() {
  const device = new XRDevice(metaQuest3);
  device.installRuntime({ forceInstall: true });
  device.stereoEnabled = true;
  return device;
}

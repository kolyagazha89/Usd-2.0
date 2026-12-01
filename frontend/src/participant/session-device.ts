/** Display a recognizable label while keeping the raw user agent out of the account interface. */
export function sessionDeviceLabel(agent:string|null):string{
 if(!agent)return 'Неизвестное устройство';
 const device=/iPad|Macintosh.*Mobile/i.test(agent)?'iPad':
  /iPhone|iPod/i.test(agent)?'iPhone':/Android/i.test(agent)?'Android':
  /Windows/i.test(agent)?'Windows':/Macintosh|Mac OS X/i.test(agent)?'Mac':
  /CrOS/i.test(agent)?'ChromeOS':/Linux/i.test(agent)?'Linux':'';
 const browser=/YaBrowser\//i.test(agent)?'Яндекс Браузер':
  /(?:EdgiOS|EdgA?|Edge)\//i.test(agent)?'Edge':
  /(?:OPR|OPiOS|Opera)\//i.test(agent)?'Opera':
  /SamsungBrowser\//i.test(agent)?'Samsung Internet':
  /(?:FxiOS|Firefox)\//i.test(agent)?'Firefox':
  /(?:CriOS|Chrome)\//i.test(agent)?'Chrome':/Version\/.*Safari\//i.test(agent)?'Safari':'';
 return browser&&device?`${browser} на ${device}`:browser||device||'Неизвестное устройство';
}

declare module "webtorrent" {
  export default class WebTorrent {
    constructor(opts?: any);
    add(torrentId: string, opts?: any, callback?: (torrent: any) => void): any;
    seed(input: any, opts?: any, callback?: (torrent: any) => void): any;
    remove(torrentId: string, opts?: any, callback?: (err?: Error) => void): void;
    destroy(callback?: (err?: Error) => void): void;
    get(torrentId: string): any | null;
    torrents: any[];
    downloadSpeed: number;
    uploadSpeed: number;
    progress: number;
    ratio: number;
  }
}

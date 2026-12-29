/** The camera frames are made from: the approved one, else the one in use. */
export const cameraOf = (shot: any): any => shot?.cameras.find((camera: any) => camera.id === (shot.approved ?? shot.inUse));

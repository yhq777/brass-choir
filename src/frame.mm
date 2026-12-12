#import <Metal/Metal.h>
#import <Foundation/Foundation.h>
#include <fstream>
#include <cstdlib>
#include <cstring>
#include <vector>
using namespace std;
static id<MTLDevice> device;
static id<MTLCommandQueue> frameQueue;
static id<MTLLibrary> lib;
static id<MTLBuffer> verts,inds,out;
static id<MTLTexture> shadowMap,depth,col;
static id<MTLRenderPipelineState> ps,pm,pg;
static id<MTLComputePipelineState> pp;
static id<MTLDepthStencilState> ds;
static int W,H,S;
static uint32_t nvert,icount;
static id<MTLTexture> texture(int w,int h,MTLPixelFormat fmt) {
    auto td=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:fmt width:w height:h mipmapped:NO];
    td.storageMode=MTLStorageModePrivate;
    td.usage=MTLTextureUsageRenderTarget|MTLTextureUsageShaderRead;
    return [device newTextureWithDescriptor:td];
}
static id<MTLRenderPipelineState> pipe(NSString *vs,NSString *fs) {
    NSError *err=nil;
    auto d=[MTLRenderPipelineDescriptor new];
    d.vertexFunction=[lib newFunctionWithName:vs];
    d.depthAttachmentPixelFormat=MTLPixelFormatDepth32Float;
    if(fs) {
        d.fragmentFunction=[lib newFunctionWithName:fs];
        d.colorAttachments[0].pixelFormat=MTLPixelFormatRGBA16Float;
    }
    auto p=[device newRenderPipelineStateWithDescriptor:d error:&err];
    if(!p){NSLog(@"%@",err);exit(3);}
    return p;
}
extern "C" int setup(int width,int height,int scale) {
    @autoreleasepool {
        W=width; H=height; S=scale;
        device=MTLCreateSystemDefaultDevice();
        if(!device) return 1;
        frameQueue=[device newCommandQueue];
        NSError *err=nil;
        NSString *source=[NSString stringWithContentsOfFile:@"src/watch.metal" encoding:NSUTF8StringEncoding error:&err];
        if(!source)return 2;
        lib=[device newLibraryWithSource:source options:nil error:&err];
        if(!lib){NSLog(@"%@",err);return 3;}
        ps=pipe(@"shadowVert",nil);
        pg=pipe(@"plane",@"ground");
        pm=pipe(@"vert",@"shade");
        pp=[device newComputePipelineStateWithFunction:[lib newFunctionWithName:@"develop"] error:&err];
        if(!pp){NSLog(@"%@",err);return 4;}
        auto d=[MTLDepthStencilDescriptor new];
        d.depthCompareFunction=MTLCompareFunctionLess;
        d.depthWriteEnabled=YES;
        ds=[device newDepthStencilStateWithDescriptor:d];
        shadowMap=texture(2048,2048,MTLPixelFormatDepth32Float);
        depth=texture(W*S,H*S,MTLPixelFormatDepth32Float);
        col=texture(W*S,H*S,MTLPixelFormatRGBA16Float);
        ifstream input("build/mesh.bin",ios::binary);
        if(!input.read((char*)&nvert,4) || !input.read((char*)&icount,4))return 5;
        if(nvert>4000000 || icount>8000000)return 5;
        verts=[device newBufferWithLength:nvert*32 options:MTLResourceStorageModeShared];
        inds=[device newBufferWithLength:icount*4 options:MTLResourceStorageModeShared];
        out=[device newBufferWithLength:W*H*4 options:MTLResourceStorageModeShared];
        if(!input.read((char*)verts.contents,nvert*32)||!input.read((char*)inds.contents,icount*4))return 6;
        return (!shadowMap || !depth || !col || !out);
    }
}
extern "C" int frame(const float* data,unsigned char* dest) {
    @autoreleasepool {
        auto cb=[frameQueue commandBuffer];
        for(int i=0;i<2;i++){
            auto pass=[MTLRenderPassDescriptor renderPassDescriptor];
            pass.depthAttachment.texture=i?depth:shadowMap;
            pass.depthAttachment.loadAction=MTLLoadActionClear;
            pass.depthAttachment.clearDepth=1.;
            pass.depthAttachment.storeAction=i?MTLStoreActionDontCare:MTLStoreActionStore;
            if(i) {
                pass.colorAttachments[0].texture=col;
                pass.colorAttachments[0].loadAction=MTLLoadActionDontCare;
                pass.colorAttachments[0].storeAction=MTLStoreActionStore;
            }
            auto e=[cb renderCommandEncoderWithDescriptor:pass];
            [e setDepthStencilState:ds];
            [e setVertexBytes:data length:80 atIndex:1];
            if(i) {
                [e setFragmentBytes:data length:80 atIndex:1];
                [e setFragmentTexture:shadowMap atIndex:0];
                [e setRenderPipelineState:pg];
                [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
            }
            [e setRenderPipelineState:i?pm:ps];
            [e setVertexBuffer:verts offset:0 atIndex:0];
            [e drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:icount indexType:MTLIndexTypeUInt32 indexBuffer:inds indexBufferOffset:0];
            [e endEncoding];
        }
        auto k=[cb computeCommandEncoder];
        [k setComputePipelineState:pp];
        [k setTexture:col atIndex:0];
        [k setBuffer:out offset:0 atIndex:0];
        [k setBytes:data length:80 atIndex:1];
        [k dispatchThreads:MTLSizeMake(W,H,1) threadsPerThreadgroup:MTLSizeMake(16,8,1)];
        [k endEncoding];
        [cb commit];[cb waitUntilCompleted];
        if(cb.error){NSLog(@"%@",cb.error);return 1;}
        memcpy(dest,out.contents,W*H*4);
        return 0;
    }
}

#include "FenceBuilder.h"
#include "Components/StaticMeshComponent.h"

AFenceBuilder::AFenceBuilder()
{
    PrimaryActorTick.bCanEverTick = false;
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

void AFenceBuilder::OnConstruction(const FTransform& Transform)
{
    Super::OnConstruction(Transform);
    if (!PostMesh)
    {
        return;
    }

    const int32 PostsPerSide = FMath::FloorToInt(FieldSize / Spacing);
    for (int32 X = 0; X < FieldsX; ++X)
    {
        for (int32 Y = 0; Y < FieldsY; ++Y)
        {
            const FVector Corner(X * (FieldSize + 300.f), Y * (FieldSize + 300.f), 0.f);
            for (int32 I = 0; I < PostsPerSide; ++I)
            {
                const float Along = I * Spacing;
                AddPost(Corner + FVector(Along, 0.f, 0.f), 0.f);
                AddPost(Corner + FVector(FieldSize, Along, 0.f), 90.f);
                AddPost(Corner + FVector(FieldSize - Along, FieldSize, 0.f), 180.f);
                AddPost(Corner + FVector(0.f, FieldSize - Along, 0.f), 270.f);
            }
        }
    }
}

void AFenceBuilder::AddPost(const FVector& Location, float Yaw)
{
    UStaticMeshComponent* Post = NewObject<UStaticMeshComponent>(this);
    Post->SetStaticMesh(PostMesh);
    Post->SetMobility(EComponentMobility::Static);
    Post->SetupAttachment(RootComponent);
    Post->SetRelativeLocationAndRotation(Location, FRotator(0.f, Yaw, 0.f));
    Post->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
    Post->RegisterComponent();
    AddInstanceComponent(Post);
}
